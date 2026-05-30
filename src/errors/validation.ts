import { TaggedError } from "better-result"

/** Request body or message failed schema validation. */
export class ValidationError extends TaggedError("ValidationError")<{
	message: string
	cause?: unknown
}>() {}

/** Alias for {@link ValidationError} in the app error union. */
export type ValidationErrorType = ValidationError
