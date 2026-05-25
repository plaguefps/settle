import type { AppError } from "./index"
import { Result, type SerializedResult } from "better-result"
import { z } from "zod"
import { NotAuthenticatedError } from "@/errors/auth"
import { RoomFullError, RoomNotFoundError } from "@/errors/lobby"
import { RateLimitError } from "@/errors/room"
import { ValidationError } from "@/errors/validation"

export type WireError = {
	tag: string
	[key: string]: unknown
}

const serializedDoErrorSchema = z.object({
	status: z.literal("error"),
	error: z.record(z.string(), z.unknown()),
})

const legacyDoErrorSchema = z.object({
	error: z.record(z.string(), z.unknown()),
})

export function toWireError(error: AppError): WireError {
	const err = serializeErr(error)
	return { tag: error._tag, ...err }
}

/** Throw for Agents `@callable` RPC — client decodes with `wireErrorFromRpc`. */
export function throwRpcError(error: AppError): never {
	throw new Error(JSON.stringify(toWireError(error)))
}

export function wireErrorFromRpc(error: unknown): WireError {
	if (!(error instanceof Error)) {
		return { tag: "UnknownError", message: String(error) }
	}
	const parsed = Result.try(() => JSON.parse(error.message) as WireError)
	if (Result.isOk(parsed) && typeof parsed.value.tag === "string") {
		return parsed.value
	}
	return { tag: "UnknownError", message: error.message }
}

/** Decode an Agents stub RPC failure into a tagged AppError when possible. */
export function appErrorFromRpc(error: unknown, fallback: AppError): AppError {
	return appErrorFromWire(wireErrorFromRpc(error)) ?? fallback
}

export function serializeOk<T>(value: T): SerializedResult<T, never> {
	return Result.serialize(Result.ok(value))
}

export function serializeErr<E extends AppError>(error: E): SerializedResult<never, E> {
	return Result.serialize(Result.err(error))
}

export function validationResponse(error: ValidationError, status = 400): Response {
	return Response.json(serializeErr(error), { status })
}

export function appErrorResponse(error: AppError, status = 400): Response {
	return Response.json(serializeErr(error), { status })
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
		case "RateLimitError":
			return typeof error.message === "string"
				? new RateLimitError({ message: error.message })
				: null
		default:
			return null
	}
}

export async function parseDoErrorResponse(
	response: Response,
	fallback: AppError,
): Promise<AppError> {
	const raw = await Result.tryPromise({
		try: async () => {
			const text = await response.text()
			return text ? JSON.parse(text) : null
		},
		catch: () => fallback,
	})
	if (Result.isError(raw) || raw.value === null) return fallback

	const serialized = serializedDoErrorSchema.safeParse(raw.value)
	if (serialized.success) {
		return appErrorFromWire(serialized.data.error) ?? fallback
	}

	const legacy = legacyDoErrorSchema.safeParse(raw.value)
	if (legacy.success) {
		return appErrorFromWire(legacy.data.error) ?? fallback
	}

	return fallback
}
