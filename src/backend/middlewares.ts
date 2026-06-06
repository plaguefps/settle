import { createMiddleware } from "@tanstack/react-start"
import { getRequest } from "@tanstack/react-start/server"
import { NotAuthenticatedError } from "@/shared/errors/auth"
import { resolvePlayerIdentity } from "@/shared/server-functions/identity"

/** Injects the Cloudflare runtime environment into the request context. */
export const cloudflareMiddleware = createMiddleware().server(async ({ next }) => {
	const { env } = await import("cloudflare:workers")
	return next({ context: { env: env } })
})

/** Injects the player identity into the request context. */
export const identityMiddleware = createMiddleware()
	.middleware([cloudflareMiddleware])
	.server(async ({ next, context }) => {
		const identity = await resolvePlayerIdentity(getRequest())
		if (!identity) {
			throw new NotAuthenticatedError({ cause: "No player identity for request" })
		}
		return next({
			context: {
				...context,
				identity,
			},
		})
	})
