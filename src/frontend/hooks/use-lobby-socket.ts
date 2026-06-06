import type { LobbyRegistryState } from "@/shared/game/protocol/agent-state"
import { useAgent } from "agents/react"
import { useEffect } from "react"

/** React hook for the lobby registry agent. */
export function useLobbySocket(enabled = true) {
	const agent = useAgent<LobbyRegistryState>({
		agent: "LobbyRegistry",
		name: "global",
		startClosed: !enabled,
	})

	useEffect(() => {
		if (enabled) {
			agent.reconnect()
		} else {
			agent.close()
		}
		return () => {
			agent.close()
		}
	}, [enabled, agent])

	return {
		rooms: enabled ? (agent.state?.rooms ?? []) : [],
		connected: enabled && agent.readyState === WebSocket.OPEN,
	}
}
