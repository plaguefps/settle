import { getCfEnv } from "@/backend/cf-env"
import { createDb } from "@/backend/db"
import { createAuth } from "@/shared/lib/auth"

/** Returns session for request. */
export async function getSessionForRequest(request: Request) {
	const cfEnv = getCfEnv()
	const auth = createAuth(createDb(cfEnv.DB))
	return auth.api.getSession({ headers: request.headers })
}

/** App session. */
export type AppSession = NonNullable<Awaited<ReturnType<typeof getSessionForRequest>>>

/** Require session. */
export async function requireSession(request: Request): Promise<AppSession | null> {
	const session = await getSessionForRequest(request)
	if (!session?.user) return null
	return session
}
