type AuthDynamicBaseURL = {
	allowedHosts: string[]
	protocol: "http" | "https" | "auto"
	fallback: string
}

/** Better Auth dynamic baseURL config derived from BETTER_AUTH_URL. */
export function authDynamicBaseURL(configuredURL: string): AuthDynamicBaseURL {
	const fallback = configuredURL.replace(/\/$/, "")
	const url = new URL(fallback)
	const allowedHosts = url.port ? [`${url.hostname}:${url.port}`, url.hostname] : [url.hostname]

	return {
		allowedHosts,
		protocol: url.protocol === "https:" ? "https" : "http",
		fallback,
	}
}
