import type { PublicRoom } from "@/shared/game/protocol"
import type { LobbyRegistryState } from "@/shared/game/protocol/agent-state"
import { useAgent } from "agents/react"
import { useEffect, useState } from "react"
import { useOnChange } from "@/frontend/hooks/use-on-change"

/** Live public room list seeded from the route loader, updated by LobbyRegistry WebSocket. */
export function usePublicRooms(initialRooms: PublicRoom[]) {
	const [rooms, setRooms] = useState(initialRooms)

	useOnChange(initialRooms, (_prev, next) => setRooms(next))

	const agent = useAgent<LobbyRegistryState>({
		agent: "LobbyRegistry",
		name: "global",
		onStateUpdate: state => {
			if (state?.rooms !== undefined) {
				setRooms(state.rooms)
			}
		},
	})

	const connected = agent.readyState === WebSocket.OPEN

	useEffect(() => {
		agent.reconnect()
		return () => {
			agent.close()
		}
	}, [agent])

	return { rooms, connected }
}
