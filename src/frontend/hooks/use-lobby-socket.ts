import type { LobbyRegistryState } from "@/shared/game/protocol/agent-state"
import { useAgent } from "agents/react"
import { useEffect } from "react"

/** React hook for the lobby registry agent. */
export function useLobbySocket() {
	const agent = useAgent<LobbyRegistryState>({
		agent: "LobbyRegistry",
		name: "global",
	})

	useEffect(() => {
		agent.reconnect()
		return () => {
			agent.close()
		}
	}, [agent])

	return {
		rooms: agent.state?.rooms ?? [],
		connected: agent.readyState === WebSocket.OPEN,
	}
}
