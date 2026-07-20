import type { GameState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { Effect } from "effect"
import {
	LOBBY_LEAVE_GRACE_MS,
	nextLobbyLeaveGeneration,
	resolveLobbyLeaveFinalize,
} from "@/backend/durable-objects/lobby-leave-grace"
import { shouldOfferPendingReconnectOnDisconnect } from "@/backend/durable-objects/pending-reconnect"
import { isBotUserId } from "@/shared/game/bots/bot-player"
import { handleLobbyLeave } from "@/shared/game/core/lobby-actions"
import {
	withPlayerDisconnected,
	withPlayersDisconnected,
} from "@/shared/game/core/player-disconnect"

/** Narrow room surface used by lobby presence / disconnect grace. */
export type LobbyPresenceRoom = {
	getState: () => GameState | null
	setState: (state: GameState) => void
	isUserConnected: (userId: UserId) => Effect.Effect<boolean>
	commitAndBroadcast: (options?: { registry?: boolean }) => Effect.Effect<void>
	notifyRoomDisconnected: (
		userId: UserId,
		room: Pick<GameState, "roomId" | "name">,
	) => Effect.Effect<void>
	markRoomIdleIfEmpty: () => void
	waitUntil: (promise: Promise<unknown>) => void
	/** Re-seat after a leave/reconnect race; `true` when the user is seated afterward. */
	ensureLobbySeat: (userId: UserId, displayName: string) => Effect.Effect<boolean>
}

/**
 * Owns lobby leave-grace generations and the connect/close/match-start presence policy
 * so {@link GameRoom} stays orchestration-only.
 */
export class LobbyPresence {
	private readonly generations = new Map<UserId, number>()

	constructor(private readonly room: LobbyPresenceRoom) {}

	/** Invalidates any in-flight delayed lobby leave for `userId`. */
	cancelQueuedLeave(userId: UserId) {
		this.generations.set(userId, nextLobbyLeaveGeneration(this.generations.get(userId)))
	}

	/**
	 * Cancel pending leave, then re-seat in lobby when the seat was removed during a remount race.
	 * Returns `false` when the socket should be rejected.
	 */
	onSocketOpened(userId: UserId, displayName: string): Effect.Effect<boolean> {
		return Effect.gen({ self: this }, function* () {
			this.cancelQueuedLeave(userId)

			const state = this.room.getState()
			if (!state) return false
			if (state.players.some(p => p.userId === userId)) return true
			if (state.phase !== "lobby") return false

			const seated = yield* this.room.ensureLobbySeat(userId, displayName)
			if (!seated) return false
			yield* this.room.commitAndBroadcast({ registry: true })
			return true
		})
	}

	/** Queue delayed lobby leave, or mark disconnected once the match has started. */
	onSocketClosed(userId: UserId): Effect.Effect<void> {
		return Effect.gen({ self: this }, function* () {
			const state = this.room.getState()
			if (!state) return

			if (state.phase === "lobby") {
				this.queueLeave(userId)
				return
			}

			yield* this.markDisconnectedAndCommit(userId)
		})
	}

	/**
	 * After lobby → match: cancel grace timers and mark socketless humans disconnected.
	 * Mutates room state only; the caller commits and broadcasts.
	 */
	onLeftLobbyPhase(): Effect.Effect<void> {
		return Effect.gen({ self: this }, function* () {
			const state = this.room.getState()
			if (!state || state.phase === "lobby") return

			const missing: UserId[] = []
			for (const player of state.players) {
				if (isBotUserId(player.userId)) continue
				if (state.disconnectedUserIds.includes(player.userId)) continue
				if (yield* this.room.isUserConnected(player.userId)) continue
				this.cancelQueuedLeave(player.userId)
				missing.push(player.userId)
			}

			const { state: next, newlyDisconnected } = withPlayersDisconnected(state, missing)
			if (newlyDisconnected.length === 0) return

			this.room.setState(next)
			yield* this.notifyNewlyDisconnected(next, newlyDisconnected)
			this.room.markRoomIdleIfEmpty()
		})
	}

	private queueLeave(userId: UserId) {
		const scheduledGeneration = nextLobbyLeaveGeneration(this.generations.get(userId))
		this.generations.set(userId, scheduledGeneration)

		this.room.waitUntil(
			Effect.gen({ self: this }, function* () {
				yield* Effect.sleep(LOBBY_LEAVE_GRACE_MS)
				const stillConnected = yield* this.room.isUserConnected(userId)
				const action = resolveLobbyLeaveFinalize(
					scheduledGeneration,
					this.generations.get(userId),
					this.room.getState()?.phase,
					stillConnected,
				)
				switch (action) {
					case "skip":
						return
					case "leave_seat":
						yield* this.finalizeLobbyLeave(userId)
						return
					default: {
						const _exhaustive: never = action
						return _exhaustive
					}
				}
			}).pipe(
				Effect.tapCause(cause => Effect.logError(cause)),
				Effect.runPromise,
			),
		)
	}

	private finalizeLobbyLeave(userId: UserId) {
		return Effect.gen({ self: this }, function* () {
			const state = this.room.getState()
			if (!state || state.phase !== "lobby") return
			if (yield* this.room.isUserConnected(userId)) return

			const nextState = handleLobbyLeave(state, userId)
			if (!nextState) return

			this.room.setState(nextState)
			yield* this.room.commitAndBroadcast({ registry: true })
			this.room.markRoomIdleIfEmpty()
		})
	}

	private markDisconnectedAndCommit(userId: UserId) {
		return Effect.gen({ self: this }, function* () {
			const state = this.room.getState()
			if (!state) return

			const next = withPlayerDisconnected(state, userId)
			if (!next) return

			this.room.setState(next)
			yield* this.room.commitAndBroadcast()
			yield* this.notifyNewlyDisconnected(next, [userId])
			this.room.markRoomIdleIfEmpty()
		})
	}

	private notifyNewlyDisconnected(state: GameState, userIds: readonly UserId[]) {
		return Effect.gen({ self: this }, function* () {
			if (!shouldOfferPendingReconnectOnDisconnect(state.phase)) return
			for (const userId of userIds) {
				if (!state.players.some(p => p.userId === userId)) continue
				yield* this.room.notifyRoomDisconnected(userId, state)
			}
		})
	}
}
