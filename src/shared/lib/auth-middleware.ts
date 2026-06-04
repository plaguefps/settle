import { createMiddleware } from "@tanstack/react-start"
import { getRequest } from "@tanstack/react-start/server"
import { getSessionForRequest, type AppSession } from "@/shared/lib/session"

/** Auth middleware. */
export const authMiddleware = createMiddleware({ type: "function" }).server(async ({ next }) => {
	const session = await getSessionForRequest(getRequest())
	if (!session?.user) {
		throw new Error("Sign in required")
	}
	return next({
		context: {
			session: session as AppSession,
		},
	})
})
