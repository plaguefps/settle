type AuthDynamicBaseURL = {
	allowedHosts: string[]
	protocol: "http" | "https" | "auto"
	fallback: string
}

/** Parses a comma-separated host allowlist (supports Better Auth wildcards). */
export function parseAllowedHosts(value: string | undefined): string[] {
	if (!value?.trim()) return []
	return value
		.split(",")
		.map(host => host.trim())
		.filter(Boolean)
}

/** Better Auth dynamic baseURL config derived from BETTER_AUTH_URL (+ optional extra hosts). */
export function authDynamicBaseURL(
	configuredURL: string,
	extraHosts: readonly string[] = [],
): AuthDynamicBaseURL {
	const fallback = configuredURL.replace(/\/$/, "")
	const url = new URL(fallback)
	const allowedHosts = new Set<string>(extraHosts)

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
