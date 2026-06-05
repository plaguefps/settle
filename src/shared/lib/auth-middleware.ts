import { createMiddleware } from "@tanstack/react-start"
import { getRequest } from "@tanstack/react-start/server"
import { Exit } from "effect"
import { AuthRuntime } from "@/backend/services/layers"
import { getSessionForRequest } from "@/shared/lib/session"

export const authMiddleware = createMiddleware({ type: "function" }).server(async ({ next }) => {
	const session = await getSessionForRequest(getRequest()).pipe(AuthRuntime.runPromiseExit)
	if (Exit.isFailure(session)) {
		throw new Error("Sign in required", { cause: session.cause })
	}
	return next({
		context: {
			session: session.value,
		},
	})
})
