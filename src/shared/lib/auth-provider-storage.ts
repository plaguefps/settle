import { isAuthProvider, type AuthProvider } from "@/shared/auth/social-providers"

const LAST_PROVIDER_KEY = "settle-last-auth-provider"
const PENDING_PROVIDER_KEY = "settle-pending-auth-provider"
const OAUTH_STARTED_KEY = "settle-oauth-started"
const PENDING_PROVIDER_TTL_MS = 15 * 60 * 1000

export const LAST_AUTH_PROVIDER_CHANGED_EVENT = "settle:last-auth-provider-changed"

type PendingAuthProviderPayload = {
	provider: AuthProvider
	expiresAt: number
}

function readPendingAuthProvider(): AuthProvider | null {
	if (typeof sessionStorage === "undefined") {
		return null
	}

	const stored = sessionStorage.getItem(PENDING_PROVIDER_KEY)
	if (!stored) {
		return null
	}

	try {
		const parsed = JSON.parse(stored) as PendingAuthProviderPayload
		if (
			typeof parsed.provider !== "string" ||
			typeof parsed.expiresAt !== "number" ||
			!isAuthProvider(parsed.provider)
		) {
			sessionStorage.removeItem(PENDING_PROVIDER_KEY)
			return null
		}

		if (Date.now() > parsed.expiresAt) {
			sessionStorage.removeItem(PENDING_PROVIDER_KEY)
			return null
		}

		return parsed.provider
	} catch {
		sessionStorage.removeItem(PENDING_PROVIDER_KEY)
		return null
	}
}

export function getLastAuthProvider(): AuthProvider | null {
	if (typeof localStorage === "undefined") {
		return null
	}

	const stored = localStorage.getItem(LAST_PROVIDER_KEY)
	if (!stored || !isAuthProvider(stored)) {
		return null
	}

	return stored
}

export function setLastAuthProvider(provider: AuthProvider): void {
	if (typeof localStorage === "undefined") {
		return
	}

	localStorage.setItem(LAST_PROVIDER_KEY, provider)

	if (typeof window !== "undefined") {
		window.dispatchEvent(new window.CustomEvent(LAST_AUTH_PROVIDER_CHANGED_EVENT))
	}
}

export function setPendingAuthProvider(provider: AuthProvider): void {
	if (typeof sessionStorage === "undefined") {
		return
	}

	const payload: PendingAuthProviderPayload = {
		provider,
		expiresAt: Date.now() + PENDING_PROVIDER_TTL_MS,
	}
	sessionStorage.setItem(PENDING_PROVIDER_KEY, JSON.stringify(payload))
	markOAuthAttemptStarted()
}

export function clearOAuthAttempt(): void {
	if (typeof sessionStorage === "undefined") {
		return
	}

	sessionStorage.removeItem(OAUTH_STARTED_KEY)
	clearPendingAuthProvider()
}

function markOAuthAttemptStarted(): void {
	if (typeof sessionStorage === "undefined") {
		return
	}

	sessionStorage.setItem(OAUTH_STARTED_KEY, "1")
}

function hasOAuthAttemptStarted(): boolean {
	if (typeof sessionStorage === "undefined") {
		return false
	}

	return sessionStorage.getItem(OAUTH_STARTED_KEY) === "1"
}

export function clearPendingAuthProvider(): void {
	if (typeof sessionStorage === "undefined") {
		return
	}

	sessionStorage.removeItem(PENDING_PROVIDER_KEY)
	sessionStorage.removeItem(OAUTH_STARTED_KEY)
}

export function commitPendingAuthProvider(): void {
	const pending = readPendingAuthProvider()
	clearPendingAuthProvider()

	if (!pending) {
		return
	}

	setLastAuthProvider(pending)
}

export function shouldCommitPendingProviderAfterSessionSettled(
	previousSession: unknown,
	nextSession: unknown,
): boolean {
	if (!nextSession) {
		return false
	}

	if (previousSession === null || previousSession === undefined) {
		return readPendingAuthProvider() !== null && hasOAuthAttemptStarted()
	}

	return false
}
