import { Result, type SerializedResult } from "better-result"
import type { AppError } from "./index"

export type WireError = {
	tag: string
	[key: string]: unknown
}

export function toWireError(error: AppError): WireError {
	return { tag: error._tag, ...error }
}

export function serializeOk<T>(value: T): SerializedResult<T, never> {
	return Result.serialize(Result.ok(value))
}

export function serializeErr<E extends AppError>(error: E): SerializedResult<never, E> {
	return Result.serialize(Result.err(error))
}
