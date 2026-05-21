import { TaggedError } from "better-result"

export class NotAuthenticatedError extends TaggedError("NotAuthenticatedError")<{
	message: string
}>() {}

export class ForbiddenError extends TaggedError("ForbiddenError")<{
	message: string
}>() {}

export type AuthError = NotAuthenticatedError | ForbiddenError
