export type AuthProvider = "google" | "discord"

const KEY = "settle-last-auth-provider"

const authProviders = new Set<AuthProvider>(["google", "discord"])

function isAuthProvider(value: string): value is AuthProvider {
	return authProviders.has(value as AuthProvider)
}

/** Returns the last social provider the user signed in with, if any. */
export function getLastAuthProvider(): AuthProvider | null {
	if (typeof localStorage === "undefined") {
		return null
	}

	const stored = localStorage.getItem(KEY)
	if (!stored || !isAuthProvider(stored)) {
		return null
	}

	return stored
}

/** Persists the social provider the user chose before OAuth redirect. */
export function setLastAuthProvider(provider: AuthProvider): void {
	if (typeof localStorage === "undefined") {
		return
	}

	localStorage.setItem(KEY, provider)
}
