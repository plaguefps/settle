import { createFileRoute } from "@tanstack/react-router"
import { getAuthFromEnv } from "@/shared/lib/auth"

/** Route. */
export const Route = createFileRoute("/api/auth/$")({
	server: {
		handlers: {
			GET: async ({ request }) => {
				const auth = await getAuthFromEnv()
				return auth.handler(request)
			},
			POST: async ({ request }) => {
				const auth = await getAuthFromEnv()
				return auth.handler(request)
			},
		},
	},
})
