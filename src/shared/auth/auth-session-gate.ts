export type AuthSessionGateMode = "require-session" | "require-guest"

export function shouldRedirectAuthSessionGate(
	isPending: boolean,
	hasSession: boolean,
	mode: AuthSessionGateMode,
): boolean {
	if (isPending) {
		return false
	}

	switch (mode) {
		case "require-session":
			return !hasSession
		case "require-guest":
			return hasSession
		default: {
			const unreachable: never = mode
			return unreachable
		}
	}
}
