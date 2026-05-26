import type { AppError } from "./index"
import { Result, type SerializedResult } from "better-result"
import { NotAuthenticatedError } from "@/errors/auth"
import { RoomFullError, RoomNotFoundError } from "@/errors/lobby"
import { ValidationError } from "@/errors/validation"

export type WireError = {
	tag: string
	[key: string]: unknown
}

export function toWireError(error: AppError): WireError {
	const err = serializeErr(error)
	return { tag: error._tag, ...err }
}

export function serializeOk<T>(value: T): SerializedResult<T, never> {
	return Result.serialize(Result.ok(value))
}

export function serializeErr<E extends AppError>(error: E): SerializedResult<never, E> {
	return Result.serialize(Result.err(error))
}

export function appErrorFromWire(error: Record<string, unknown>): AppError | null {
	const tag = (error._tag ?? error.tag) as string | undefined
	if (!tag) return null

	switch (tag) {
		case "ValidationError":
			return typeof error.message === "string"
				? new ValidationError({ message: error.message, cause: error.cause })
				: null
		case "RoomFullError":
			return typeof error.roomId === "string" && typeof error.maxPlayers === "number"
				? new RoomFullError({
						roomId: error.roomId,
						maxPlayers: error.maxPlayers,
					})
				: null
		case "RoomNotFoundError":
			return typeof error.roomId === "string"
				? new RoomNotFoundError({ roomId: error.roomId })
				: null
		case "NotAuthenticatedError":
			return typeof error.message === "string"
				? new NotAuthenticatedError({ message: error.message })
				: null
		default:
			return null
	}
}

export function deserializeDoRpc<T, E extends AppError>(
	wire: unknown,
	fallback: AppError,
): Result<T, E> {
	const parsed = Result.deserialize<T, unknown>(wire as SerializedResult<T, unknown>)
	if (Result.isOk(parsed)) return Result.ok(parsed.value)
	const wireError = parsed.error
	if (typeof wireError === "object" && wireError !== null && "_tag" in wireError) {
		const tag = (wireError as { _tag: string })._tag
		if (tag === "RoomFullError" || tag === "RoomNotFoundError" || tag === "ValidationError") {
			const restored = appErrorFromWire(wireError as Record<string, unknown>)
			if (restored) return Result.err(restored as E)
		}
	}
	const error =
		appErrorFromWire(
			typeof wireError === "object" && wireError !== null
				? (wireError as Record<string, unknown>)
				: {},
		) ?? fallback
	return Result.err(error as E)
}
