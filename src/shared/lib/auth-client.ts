import { createAuthClient } from "better-auth/react"
import { BETTER_AUTH_URL } from "@/shared/auth/better-auth-url"

type AuthClient = ReturnType<typeof createAuthClient>

export const authClient = createAuthClient({
	baseURL: BETTER_AUTH_URL,
})

/** Session. */
export type Session = AuthClient["$Infer"]["Session"]
