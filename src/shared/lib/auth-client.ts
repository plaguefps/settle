import { createAuthClient } from "better-auth/react"
import { getCurrentRequest, resolveAuthClientBaseURL } from "@/shared/auth/auth-origin"

type AuthClient = ReturnType<typeof createAuthClient>

let browserAuthClient: AuthClient | undefined
const serverAuthClients = new WeakMap<Request, AuthClient>()

function createAuthClientForRuntime(): AuthClient {
	return createAuthClient({
		baseURL: resolveAuthClientBaseURL(),
	})
}

function getAuthClient(): AuthClient {
	if (typeof window !== "undefined") {
		browserAuthClient ??= createAuthClientForRuntime()
		return browserAuthClient
	}

	const request = getCurrentRequest()
	if (request) {
		const existingClient = serverAuthClients.get(request)
		if (existingClient) {
			return existingClient
		}

		const client = createAuthClientForRuntime()
		serverAuthClients.set(request, client)
		return client
	}

	return createAuthClientForRuntime()
}

/** Proxy preserves authClient.useSession() ergonomics while lazily creating one client per SSR request. */
export const authClient = new Proxy({} as AuthClient, {
	get(_target, prop, receiver) {
		return Reflect.get(getAuthClient(), prop, receiver)
	},
})

/** Session. */
export type Session = AuthClient["$Infer"]["Session"]
