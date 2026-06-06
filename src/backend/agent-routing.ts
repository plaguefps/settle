import { routeAgentRequest } from "agents"
import { Exit } from "effect"
import { AuthRuntime } from "@/backend/services/layers"
import { getSessionForRequest, type AppSession } from "@/shared/lib/session"

/** Rejects cross-user access to `/agents/user-session/{userId}`. */
export function enforceAgentAccess(url: URL, session: AppSession): Response | null {
	const parts = url.pathname.split("/").filter(Boolean)
	if (parts.length < 3 || parts[0] !== "agents") return null

	const agentSegment = parts[1]
	const instanceId = parts[2]
	if (!agentSegment || !instanceId) return null

	if (agentSegment === "user-session" && instanceId !== session.user.id) {
		return new Response("Forbidden", { status: 403 })
	}

	return null
}

/** Injects authenticated session fields expected by agent `onConnect` handlers. */
export function injectSessionQueryParams(request: Request, session: AppSession): Request {
	const url = new URL(request.url)
	url.searchParams.set("userId", session.user.id)
	url.searchParams.set("displayName", session.user.name ?? "Player")
	return new Request(url, request)
}

/** Authenticates and routes `/agents/*` requests to the matching DO agent. */
export async function routeAuthenticatedAgentRequest(
	request: Request,
	env: Env,
): Promise<Response | undefined> {
	const sessionExit = await getSessionForRequest(request).pipe(AuthRuntime.runPromiseExit)
	if (Exit.isFailure(sessionExit)) {
		return new Response("Unauthorized", { status: 401 })
	}

	const session = sessionExit.value
	const denied = enforceAgentAccess(new URL(request.url), session)
	if (denied) return denied

	return (
		(await routeAgentRequest(request, env, {
			onBeforeConnect: req => injectSessionQueryParams(req, session),
		})) ?? undefined
	)
}
