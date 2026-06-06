/** Access policy for a routed agent segment. */
export type AgentAccessPolicy = {
	requiresIdentity: boolean
	enforceInstanceMatch: boolean
}

const DEFAULT_AGENT_ACCESS: AgentAccessPolicy = {
	requiresIdentity: false,
	enforceInstanceMatch: false,
}

/** Agent segment → connection policy. Unknown segments use {@link DEFAULT_AGENT_ACCESS}. */
export const AGENT_ACCESS = {
	"lobby-registry": { requiresIdentity: false, enforceInstanceMatch: false },
	"game-room": { requiresIdentity: true, enforceInstanceMatch: false },
	"user-session": { requiresIdentity: true, enforceInstanceMatch: true },
} as const satisfies Record<string, AgentAccessPolicy>

/** Returns the access policy for an agent path segment. */
export function getAgentAccessPolicy(agentSegment: string): AgentAccessPolicy {
	return AGENT_ACCESS[agentSegment as keyof typeof AGENT_ACCESS] ?? DEFAULT_AGENT_ACCESS
}

export function getAgentPathParts(url: URL) {
	const parts = url.pathname.split("/").filter(Boolean)
	if (parts.length < 3 || parts[0] !== "agents") return null

	const agentSegment = parts[1]
	const instanceId = parts[2]
	if (!agentSegment || !instanceId) return null

	return { agentSegment, instanceId }
}
