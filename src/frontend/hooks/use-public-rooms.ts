import type { PublicRoom } from "@/shared/game/protocol"
import type { LobbyRegistryState } from "@/shared/game/protocol/agent-state"
import { useAgent } from "agents/react"
import { useEffect, useRef, useState } from "react"

/** Live public room list seeded from the route loader, updated by LobbyRegistry WebSocket. */
export function usePublicRooms(initialRooms: PublicRoom[]) {
	const [rooms, setRooms] = useState(initialRooms)
	// HTTP loader data is authoritative until the first server `onStateUpdate` after connect.
	const serverStateReceivedRef = useRef(false)

	const agent = useAgent<LobbyRegistryState>({
		agent: "LobbyRegistry",
		name: "global",
		onStateUpdate: () => {
			serverStateReceivedRef.current = true
		},
	})

	const connected = agent.readyState === WebSocket.OPEN

	useEffect(() => {
		setRooms(initialRooms)
	}, [initialRooms])

	useEffect(() => {
		agent.reconnect()
		return () => {
			agent.close()
		}
	}, [agent])

	useEffect(() => {
		if (!connected) {
			serverStateReceivedRef.current = false
			return
		}
		if (!serverStateReceivedRef.current || agent.state?.rooms === undefined) return
		setRooms(agent.state.rooms)
	}, [connected, agent.state?.rooms])

	return { rooms, connected }
}
