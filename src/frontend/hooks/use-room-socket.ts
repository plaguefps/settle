import type { GameRoom } from "@/backend/durable-objects/game-room"
import type { UserSessionState } from "@/shared/game/protocol/agent-state"
import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import { useAgent } from "agents/react"
import { Option } from "effect"
import { useCallback, useEffect, useRef, useState } from "react"
import { usePlayerIdentity } from "@/frontend/hooks/use-player-identity"
import { parseMessage, type GameAction } from "@/shared/game/protocol"
import { decodePlayerPrivateState } from "@/shared/game/protocol/decode-private-state"
import { isPlayActionError } from "@/shared/game/protocol/play-action"

export type RoomBootstrapSnapshot = {
	publicState: GamePublicState
	privateState: PlayerPrivateState
}

/** React hook for the game room agent. */
export function useRoomSocket(
	roomId: string,
	ready = true,
	bootstrapSnapshot?: RoomBootstrapSnapshot,
) {
	const [publicState, setPublicState] = useState<GamePublicState | null>(
		() => bootstrapSnapshot?.publicState ?? null,
	)
	const [privateState, setPrivateState] = useState<PlayerPrivateState | null>(
		() => bootstrapSnapshot?.privateState ?? null,
	)
	const [connected, setConnected] = useState(false)
	const [lastError, setLastError] = useState<{ message?: string } | null>(null)
	const reconnectTokenRef = useRef(crypto.randomUUID())

	const isActive = ready && !!roomId

	useEffect(() => {
		setPublicState(bootstrapSnapshot?.publicState ?? null)
		setPrivateState(bootstrapSnapshot?.privateState ?? null)
		setLastError(null)
	}, [roomId, bootstrapSnapshot])

	const agent = useAgent<GameRoom, GamePublicState | null>({
		agent: "GameRoom",
		name: roomId || "pending",
		query: { token: reconnectTokenRef.current },
		startClosed: !isActive,
		onOpen: () => setConnected(true),
		onClose: () => setConnected(false),
		onStateUpdate: state => {
			if (state) setPublicState(state)
		},
		onMessage: event => {
			const msg = parseMessage(event.data as string)
			if (msg?.type === "event" && msg.name === "private") {
				const decoded = decodePlayerPrivateState(msg.payload)
				if (Option.isSome(decoded)) setPrivateState(decoded.value)
			}
		},
	})

	useEffect(() => {
		if (isActive) {
			agent.reconnect()
		} else {
			agent.close()
			setConnected(false)
		}
		return () => {
			agent.close()
		}
	}, [isActive, roomId, agent])

	const sendAction = useCallback(
		async (action: GameAction) => {
			if (!isActive) return
			if (agent.readyState !== WebSocket.OPEN) {
				setLastError({ message: "Not connected to room" })
				return
			}

			setLastError(null)
			try {
				const result = await agent.stub.playAction(action)
				if (result && isPlayActionError(result)) {
					setLastError(result)
				}
			} catch (error) {
				setLastError({
					message: error instanceof Error ? error.message : "Action failed",
				})
			}
		},
		[isActive, agent],
	)

	return {
		publicState,
		privateState,
		connected: isActive && connected,
		lastError,
		sendAction,
	}
}

/** React hook for the per-user session agent. */
export function useUserSocket() {
	const { identity, isReady } = usePlayerIdentity()
	const userId = isReady && identity ? identity.userId : ""
	const isActive = isReady && !!userId

	const agent = useAgent<UserSessionState>({
		agent: "UserSession",
		name: userId || "pending",
		startClosed: !isActive,
	})

	useEffect(() => {
		if (isActive) {
			agent.reconnect()
		} else {
			agent.close()
		}
		return () => {
			agent.close()
		}
	}, [isActive, userId, agent])

	return { pendingRoom: isActive ? (agent.state?.pendingRoom ?? null) : null }
}
