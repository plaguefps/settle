import { TaggedError } from "better-result"

/** Request lacks a valid authenticated session. */
export class NotAuthenticatedError extends TaggedError("NotAuthenticatedError")<{
	message: string
}>() {}

/** Authenticated user is not allowed to perform this action. */
export class ForbiddenError extends TaggedError("ForbiddenError")<{
	message: string
}>() {}

/** Union of authentication and authorization errors. */
export type AuthError = NotAuthenticatedError | ForbiddenError
