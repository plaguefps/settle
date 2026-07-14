import type { GameRoom } from "@/backend/durable-objects/game-room"
import type { SendActionResult } from "@/frontend/hooks/send-action-result"
import type { UserSessionState } from "@/shared/game/protocol/agent-state"
import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import type { ReconnectToken } from "@/shared/types/ids"
import { useAgent } from "agents/react"
import { Option } from "effect"
import { useCallback, useEffect, useRef, useState } from "react"
import { RECONNECT_SUPERSEDED_CLOSE_CODE } from "@/backend/durable-objects/reconnect-session"
import { failRpcSystem, presentPlayActionError } from "@/frontend/hooks/present-play-action-error"
import { useOnChange } from "@/frontend/hooks/use-on-change"
import { usePlayerIdentity } from "@/frontend/hooks/use-player-identity"
import {
	clearRoomReconnectToken,
	decodeReconnectTokenPayload,
	loadRoomReconnectToken,
	saveRoomReconnectToken,
} from "@/frontend/lib/room-reconnect-token"
import { parseMessage, type GameAction } from "@/shared/game/protocol"
import { decodePlayerPrivateState } from "@/shared/game/protocol/decode-private-state"
import { decodePlayActionResult } from "@/shared/rpc"
import { isRpcOk } from "@/shared/rpc/result"

const ACTION_HINT_MS = 2500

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
	const [socketConnected, setSocketConnected] = useState(false)
	const [actionHint, setActionHint] = useState<string | null>(null)
	const [lastError, setLastError] = useState<string | null>(null)
	const hintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const [reconnectToken, setReconnectToken] = useState<ReconnectToken | null>(() =>
		loadRoomReconnectToken(roomId),
	)

	const isActive = ready && !!roomId

	const clearActionHintTimer = useCallback(() => {
		if (hintTimerRef.current) {
			clearTimeout(hintTimerRef.current)
			hintTimerRef.current = null
		}
	}, [])

	const showActionHint = useCallback(
		(message: string) => {
			clearActionHintTimer()
			setActionHint(message)
			hintTimerRef.current = setTimeout(() => {
				setActionHint(null)
				hintTimerRef.current = null
			}, ACTION_HINT_MS)
		},
		[clearActionHintTimer],
	)

	const resetFromBootstrap = useCallback((snapshot: RoomBootstrapSnapshot | undefined) => {
		setPublicState(snapshot?.publicState ?? null)
		setPrivateState(snapshot?.privateState ?? null)
		setActionHint(null)
		setLastError(null)
	}, [])

	useOnChange(roomId, () => {
		resetFromBootstrap(bootstrapSnapshot)
		setReconnectToken(loadRoomReconnectToken(roomId))
	})
	useOnChange(bootstrapSnapshot, () => resetFromBootstrap(bootstrapSnapshot))

	useEffect(() => {
		clearActionHintTimer()
	}, [roomId, bootstrapSnapshot, clearActionHintTimer])

	useEffect(() => () => clearActionHintTimer(), [clearActionHintTimer])

	const agent = useAgent<GameRoom, GamePublicState | null>({
		agent: "GameRoom",
		name: roomId || "pending",
		query: reconnectToken ? { token: reconnectToken } : {},
		queryDeps: [reconnectToken],
		startClosed: !isActive,
		onOpen: () => setSocketConnected(true),
		onClose: () => setSocketConnected(false),
		shouldReconnectOnClose: event => {
			if (event.code === RECONNECT_SUPERSEDED_CLOSE_CODE) {
				clearRoomReconnectToken(roomId)
				setReconnectToken(null)
				return false
			}
			return true
		},
		onStateUpdate: state => {
			if (state) setPublicState(state)
		},
		onMessage: event => {
			const msg = parseMessage(event.data as string)
			if (msg?.type !== "event") return
			switch (msg.name) {
				case "private": {
					const decoded = decodePlayerPrivateState(msg.payload)
					if (Option.isSome(decoded)) setPrivateState(decoded.value)
					break
				}
				case "reconnect_token": {
					const token = decodeReconnectTokenPayload(msg.payload)
					if (!token) break
					saveRoomReconnectToken(roomId, token)
					setReconnectToken(token)
					break
				}
				default:
					break
			}
		},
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
	}, [isActive, roomId, agent])

	const sendAction = useCallback(
		async (action: GameAction): Promise<SendActionResult> => {
			const feedback = { setLastError, showActionHint }

			if (!isActive) return { ok: true }
			if (agent.readyState !== WebSocket.OPEN) {
				return failRpcSystem("Not connected to room", feedback)
			}

			setLastError(null)
			const result = await agent.stub.playAction(action)
			const decoded = decodePlayActionResult(result)
			if (!decoded) {
				return failRpcSystem("Action failed", feedback)
			}

			if (isRpcOk(decoded)) {
				setActionHint(null)
				return { ok: true }
			}

			return presentPlayActionError(decoded.error, feedback)
		},
		[isActive, agent, showActionHint],
	)

	return {
		publicState,
		privateState,
		connected: isActive && socketConnected,
		actionHint,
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
