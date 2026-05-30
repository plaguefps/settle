import { createAuthClient } from "better-auth/react"

/** Auth client. */
export const authClient = createAuthClient()

/** Session. */
export type Session = typeof authClient.$Infer.Session
