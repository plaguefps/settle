export const SOCIAL_AUTH_PROVIDERS = ["google", "discord"] as const

export type AuthProvider = (typeof SOCIAL_AUTH_PROVIDERS)[number]

export function isAuthProvider(value: string): value is AuthProvider {
	return (SOCIAL_AUTH_PROVIDERS as readonly string[]).includes(value)
}
