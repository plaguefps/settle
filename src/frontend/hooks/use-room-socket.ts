import type { SendActionResult } from "@/frontend/hooks/send-action-result"
import type { PendingReconnectRoom } from "@/shared/game/protocol/notifications"
import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import { Option } from "effect"
import * as S from "effect/Schema"
import { useCallback, useEffect, useRef, useState } from "react"
import { failRpcSystem, presentPlayActionError } from "@/frontend/hooks/present-play-action-error"
import { useOnChange } from "@/frontend/hooks/use-on-change"
import { usePlayerIdentity } from "@/frontend/hooks/use-player-identity"
import { parseMessage, type GameAction } from "@/shared/game/protocol"
import { decodePlayerPrivateState } from "@/shared/game/protocol/decode-private-state"
import { decodeUserSessionSocketMessage } from "@/shared/game/protocol/session-socket"
import { GamePublicStateSchema } from "@/shared/game/protocol/state/game"
import { decodePlayActionResult } from "@/shared/rpc"
import { isRpcOk } from "@/shared/rpc/result"
import { playActionFn } from "@/shared/server-functions/room"
import { createReconnectToken } from "@/shared/types/ids"

const ACTION_HINT_MS = 2500

const decodePublicState = S.decodeUnknownOption(GamePublicStateSchema)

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
	const [reconnectToken] = useState(() => createReconnectToken())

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

	useOnChange(roomId, () => resetFromBootstrap(bootstrapSnapshot))
	useOnChange(bootstrapSnapshot, () => resetFromBootstrap(bootstrapSnapshot))

	useEffect(() => {
		clearActionHintTimer()
	}, [roomId, bootstrapSnapshot, clearActionHintTimer])

	useEffect(() => () => clearActionHintTimer(), [clearActionHintTimer])

	const socketRef = useRef<WebSocket | null>(null)

	useEffect(() => {
		if (!isActive) return
		const protocol = window.location.protocol === "https:" ? "wss:" : "ws:"
		const params = new URLSearchParams({ roomId, token: reconnectToken })
		const socket = new WebSocket(`${protocol}//${window.location.host}/ws/room?${params}`)
		socketRef.current = socket
		socket.addEventListener("open", () => setSocketConnected(true))
		socket.addEventListener("close", () => setSocketConnected(false))
		socket.addEventListener("message", event => {
			if (typeof event.data !== "string") return
			const msg = parseMessage(event.data)
			if (msg?.type !== "event") return
			if (msg.name === "public") {
				const decoded = decodePublicState(msg.payload)
				if (Option.isSome(decoded)) setPublicState(decoded.value)
				return
			}
			if (msg.name === "private") {
				const decoded = decodePlayerPrivateState(msg.payload)
				if (Option.isSome(decoded)) setPrivateState(decoded.value)
			}
		})
		return () => {
			socket.close()
			if (socketRef.current === socket) socketRef.current = null
			setSocketConnected(false)
		}
	}, [isActive, roomId, reconnectToken])

	const sendAction = useCallback(
		async (action: GameAction): Promise<SendActionResult> => {
			const feedback = { setLastError, showActionHint }

			if (!isActive) return { ok: true }
			if (socketRef.current?.readyState !== WebSocket.OPEN) {
				return failRpcSystem("Not connected to room", feedback)
			}

			setLastError(null)
			const result = JSON.parse(await playActionFn({ data: { roomId, action } }))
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
		[isActive, roomId, showActionHint],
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

/** React hook for the per-user session WebSocket. */
export function useUserSocket() {
	const { identity, isReady } = usePlayerIdentity()
	const userId = isReady && identity ? identity.userId : ""
	const isActive = isReady && !!userId
	const [pendingRoom, setPendingRoom] = useState<PendingReconnectRoom | null>(null)

	useEffect(() => {
		if (!isActive) return
		const protocol = window.location.protocol === "https:" ? "wss:" : "ws:"
		const socket = new WebSocket(`${protocol}//${window.location.host}/ws/session`)
		socket.addEventListener("message", event => {
			if (typeof event.data !== "string") return
			const decoded = decodeUserSessionSocketMessage(event.data)
			if (Option.isSome(decoded)) setPendingRoom(decoded.value.pendingRoom)
		})
		return () => {
			socket.close()
			setPendingRoom(null)
		}
	}, [isActive, userId])

	return { pendingRoom: isActive ? pendingRoom : null }
}
