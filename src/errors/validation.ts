import { TaggedError } from "better-result"

export class ValidationError extends TaggedError("ValidationError")<{
	message: string
	cause?: unknown
}>() {}

export type ValidationErrorType = ValidationError
