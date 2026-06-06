import type { PlayerIdentity } from "@/shared/types/player-identity"
import { routeAgentRequest } from "agents"
import { resolvePlayerIdentity } from "@/shared/server-functions/identity"
import { getAgentAccessPolicy, getAgentPathParts } from "@/shared/types/agent-access"

/** Injects player identity fields expected by agent `onConnect` handlers. */
export function injectIdentityQueryParams(request: Request, identity: PlayerIdentity): Request {
	const url = new URL(request.url)
	url.searchParams.set("userId", identity.userId)
	url.searchParams.set("displayName", identity.displayName)
	return new Request(url, request)
}

/** Routes `/agents/*` requests to the matching DO agent. */
export async function routeAgentRequestWithIdentity(
	request: Request,
	env: Env,
): Promise<Response | undefined> {
	const url = new URL(request.url)
	const parts = getAgentPathParts(url)
	if (!parts) return undefined

	const policy = getAgentAccessPolicy(parts.agentSegment)
	const identity = policy.requiresIdentity ? await resolvePlayerIdentity(request) : null

	if (policy.requiresIdentity && !identity) {
		return new Response("Unauthorized", { status: 401 })
	}

	if (identity && policy.enforceInstanceMatch && parts.instanceId !== identity.userId) {
		return new Response("Forbidden", { status: 403 })
	}

	return (
		(await routeAgentRequest(request, env, {
			onBeforeConnect: req => (identity ? injectIdentityQueryParams(req, identity) : req),
		})) ?? undefined
	)
}
