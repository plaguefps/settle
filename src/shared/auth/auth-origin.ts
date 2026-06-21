import { getRequest } from "@tanstack/react-start/server"
import { createIsomorphicFn } from "@tanstack/start-fn-stubs"

type AuthDynamicBaseURL = {
	allowedHosts: string[]
	protocol: "http" | "https" | "auto"
	fallback: string
}

/** Better Auth dynamic baseURL config derived from the canonical auth URL env. */
export function authDynamicBaseURL(configuredURL: string): AuthDynamicBaseURL {
	const fallback = configuredURL.replace(/\/$/, "")
	const url = new URL(fallback)
	const allowedHosts = new Set<string>(["localhost:*", "127.0.0.1:*", "*.trycloudflare.com"])

	if (url.port) {
		allowedHosts.add(`${url.hostname}:${url.port}`)
	}

	allowedHosts.add(url.hostname)

	return {
		allowedHosts: [...allowedHosts],
		protocol: url.protocol === "https:" ? "https" : "http",
		fallback,
	}
}

/** Resolves the auth API base URL for the current runtime. */
export const resolveAuthClientBaseURL = createIsomorphicFn()
	.server(() => {
		try {
			return new URL(getRequest().url).origin
		} catch {
			return "http://localhost:3000"
		}
	})
	.client(() => window.location.origin)

/** Returns the active request during SSR, or null in the browser. */
export const getCurrentRequest = createIsomorphicFn()
	.server(() => {
		try {
			return getRequest()
		} catch {
			return null
		}
	})
	.client(() => null)
