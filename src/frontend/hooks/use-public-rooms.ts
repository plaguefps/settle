import type { PublicRoom } from "@/shared/game/protocol"
import { Option } from "effect"
import { useEffect, useState } from "react"
import { useOnChange } from "@/frontend/hooks/use-on-change"
import { decodeLobbySocketMessage } from "@/shared/game/protocol/lobby-socket"

/** Live public room list seeded from the route loader, updated by the lobby WebSocket. */
export function usePublicRooms(initialRooms: PublicRoom[]) {
	const [rooms, setRooms] = useState(initialRooms)
	const [connected, setConnected] = useState(false)

	useOnChange(initialRooms, (_prev, next) => setRooms(next))

	useEffect(() => {
		const protocol = window.location.protocol === "https:" ? "wss:" : "ws:"
		const socket = new WebSocket(`${protocol}//${window.location.host}/ws/lobby`)
		socket.addEventListener("open", () => setConnected(true))
		socket.addEventListener("close", () => setConnected(false))
		socket.addEventListener("message", event => {
			if (typeof event.data !== "string") return
			const decoded = decodeLobbySocketMessage(event.data)
			if (Option.isSome(decoded)) setRooms([...decoded.value.rooms])
		})
		return () => {
			socket.close()
		}
	}, [])

	return { rooms, connected }
}
