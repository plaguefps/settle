import type { PublicRoom } from "@/game/protocol/messages"
import { Exit } from "effect"
import * as S from "effect/Schema"
import { useEffect, useRef, useState } from "react"
import { createEnvelope, PublicRoomSchema, parseMessage } from "@/game/protocol/messages"

const decodePublicRooms = S.decodeUnknownExit(S.Array(PublicRoomSchema))

/** React hook for lobby socket. */
export function useLobbySocket(enabled: boolean) {
	const [rooms, setRooms] = useState<PublicRoom[]>([])
	const [connected, setConnected] = useState(false)
	const wsRef = useRef<WebSocket | null>(null)
	const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

	useEffect(() => {
		if (!enabled || typeof window === "undefined") {
			setRooms([])
			setConnected(false)
			return
		}

		const connect = () => {
			if (reconnectTimerRef.current) {
				clearTimeout(reconnectTimerRef.current)
				reconnectTimerRef.current = null
			}

			if (wsRef.current) {
				wsRef.current.onclose = null
				wsRef.current.close()
			}

			const protocol = window.location.protocol === "https:" ? "wss:" : "ws:"
			const ws = new WebSocket(`${protocol}//${window.location.host}/api/ws/lobby`)
			wsRef.current = ws

			ws.onopen = () => setConnected(true)
			ws.onclose = () => {
				setConnected(false)
				setRooms([])
				reconnectTimerRef.current = setTimeout(connect, 2000)
			}
			ws.onmessage = ev => {
				const msg = parseMessage(ev.data as string)
				if (msg?.type !== "event" || msg.name !== "public_rooms") return
				const exit = decodePublicRooms(msg.payload)
				if (Exit.isSuccess(exit)) setRooms([...exit.value])
			}
		}

		connect()

		const interval = setInterval(() => {
			if (wsRef.current?.readyState === WebSocket.OPEN) {
				wsRef.current.send(JSON.stringify(createEnvelope("action", "heartbeat", {})))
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
	}, [enabled])

	return { rooms, connected }
}
