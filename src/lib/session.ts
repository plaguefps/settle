import { getCfEnv } from "@/cf-env"
import { createDb } from "@/db"
import { createAuth } from "@/lib/auth"

export async function getSessionForRequest(request: Request) {
	const cfEnv = getCfEnv()
	const auth = createAuth(createDb(cfEnv.DB))
	return auth.api.getSession({ headers: request.headers })
}

export type AppSession = NonNullable<Awaited<ReturnType<typeof getSessionForRequest>>>

export async function requireSession(request: Request): Promise<AppSession | null> {
	const session = await getSessionForRequest(request)
	if (!session?.user) return null
	return session
}
