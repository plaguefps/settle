import type { WireDomainError } from "@/shared/errors/wire"
import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import { useCallback, useEffect, useRef, useState } from "react"
import { asWireDomainError } from "@/shared/errors/wire"
import {
	createEnvelope,
	parseMessage,
	type MessageEnvelope,
	type PendingReconnectRoom,
} from "@/shared/game/protocol"

/** React hook for room socket. */
export function useRoomSocket(
	roomId: string,
	userId: string,
	_displayName: string,
	enabled = true,
) {
	const [publicState, setPublicState] = useState<GamePublicState | null>(null)
	const [privateState, setPrivateState] = useState<PlayerPrivateState | null>(null)
	const [connected, setConnected] = useState(false)
	const [lastError, setLastError] = useState<WireDomainError | null>(null)
	const wsRef = useRef<WebSocket | null>(null)
	const reconnectTokenRef = useRef(crypto.randomUUID())
	const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

	useEffect(() => {
		setPublicState(null)
		setPrivateState(null)
		setLastError(null)
	}, [roomId])

	const handleMessage = useCallback((msg: MessageEnvelope) => {
		if (msg.type === "event" && msg.name === "state") {
			setPublicState(msg.payload as GamePublicState)
		}
		if (msg.type === "event" && msg.name === "private") {
			setPrivateState(msg.payload as PlayerPrivateState)
		}
		if (msg.type === "error") {
			setLastError(asWireDomainError(msg.payload))
		}
	}, [])

	const connect = useCallback(() => {
		if (typeof window === "undefined" || !enabled || !userId || !roomId) return

		if (wsRef.current) {
			wsRef.current.onclose = null
			wsRef.current.close()
		}

		const protocol = window.location.protocol === "https:" ? "wss:" : "ws:"
		const url = `${protocol}//${window.location.host}/api/ws/room/${roomId}?token=${reconnectTokenRef.current}`
		const ws = new WebSocket(url)
		wsRef.current = ws

		ws.onopen = () => {
			setConnected(true)
		}
		ws.onclose = () => {
			setConnected(false)
			if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current)
			reconnectTimerRef.current = setTimeout(connect, 2000)
		}
		ws.onmessage = ev => {
			const msg = parseMessage(ev.data as string)
			if (msg) handleMessage(msg)
		}
	}, [roomId, userId, enabled, handleMessage])

	useEffect(() => {
		if (!userId || !enabled) return

		connect()
		const interval = setInterval(() => {
			const ws = wsRef.current
			if (ws?.readyState === WebSocket.OPEN) {
				const { type: _t, ...payload } = { type: "heartbeat" as const }
				ws.send(JSON.stringify(createEnvelope("action", "heartbeat", payload)))
			}
		}, 30000)

		return () => {
			clearInterval(interval)
			if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current)
			if (wsRef.current) {
				wsRef.current.onclose = null
				wsRef.current.close()
			}
		}
	}, [connect, userId, enabled])

	const sendAction = useCallback((action: GameAction) => {
		const ws = wsRef.current
		if (!ws || ws.readyState !== WebSocket.OPEN) return
		const { type, ...payload } = action
		const requestId = crypto.randomUUID()
		ws.send(JSON.stringify(createEnvelope("action", type, payload, requestId)))
		setLastError(null)
	}, [])

	return {
		publicState,
		privateState,
		connected,
		lastError,
		sendAction,
		setPublicState,
		setPrivateState,
	}
}

/** React hook for user socket. */
export function useUserSocket(enabled: boolean) {
	const [pendingRoom, setPendingRoom] = useState<PendingReconnectRoom | null>(null)
	const wsRef = useRef<WebSocket | null>(null)

	useEffect(() => {
		if (!enabled || typeof window === "undefined") return
		const protocol = window.location.protocol === "https:" ? "wss:" : "ws:"
		const ws = new WebSocket(`${protocol}//${window.location.host}/api/ws/user`)
		wsRef.current = ws

		ws.onmessage = ev => {
			const msg = parseMessage(ev.data as string)
			if (msg?.type !== "event") return

			if (msg.name === "pending_room" || msg.name === "room_disconnected") {
				const payload = msg.payload as PendingReconnectRoom
				if (typeof payload?.roomId === "string" && payload.roomId.length > 0) {
					setPendingRoom(payload)
				}
			} else if (msg.name === "room_reconnected" || msg.name === "room_kicked") {
				setPendingRoom(null)
			}
		}

		const interval = setInterval(() => {
			if (ws.readyState === WebSocket.OPEN) {
				ws.send(JSON.stringify(createEnvelope("action", "heartbeat", {})))
			}
		}, 30000)

		return () => {
			clearInterval(interval)
			ws.close()
		}
	}, [enabled])

	return { pendingRoom }
}
