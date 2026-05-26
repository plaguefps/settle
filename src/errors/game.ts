import type { AppError } from "@/errors"
import type { Piece, Resource, ResourceHand } from "@/game/types"
import { TaggedError } from "better-result"
import { PIECES, RESOURCES } from "@/game/types"

function isResourceRecord(value: unknown): value is Record<Resource, number> {
	if (!value || typeof value !== "object") return false
	const record = value as Record<string, unknown>
	return RESOURCES.every(r => typeof record[r] === "number")
}

function isPiece(value: unknown): value is Piece {
	return typeof value === "string" && (PIECES as readonly string[]).includes(value)
}

/** Human-readable message for domain errors (e.g. over WebSocket). */
export function formatAppError(error: AppError | null): string | null {
	if (!error) return null

	if (error._tag === "InsufficientResourcesError") {
		const { needed, have } = error
		if (isResourceRecord(needed) && isResourceRecord(have)) {
			const missing = RESOURCES.filter(r => have[r] < (needed[r] ?? 0)).map(
				r => `${needed[r] ?? 0} ${r} (have ${have[r]})`,
			)
			if (missing.length > 0) {
				return `Insufficient resources: need ${missing.join(", ")}`
			}
		}
	}

	if (error._tag === "InsufficientPiecesError") {
		const { piece, available } = error
		if (isPiece(piece) && typeof available === "number") {
			return `No ${piece} pieces left in your supply (${available} remaining)`
		}
	}

	if (typeof error.message === "string" && error.message.length > 0) return error.message
	if ("reason" in error && typeof error.reason === "string") return error.reason
	return error._tag
}

export class InvalidActionError extends TaggedError("InvalidActionError")<{
	action: string
	reason: string
	phase: string
	message: string
}>() {}

export class WrongPhaseError extends TaggedError("WrongPhaseError")<{
	expected: string
	actual: string
	message: string
}>() {}

export class NotYourTurnError extends TaggedError("NotYourTurnError")<{
	playerId: string
	message: string
}>() {}

export class InsufficientResourcesError extends TaggedError("InsufficientResourcesError")<{
	needed: Partial<ResourceHand>
	have: ResourceHand
	message: string
}>() {}

export class InsufficientPiecesError extends TaggedError("InsufficientPiecesError")<{
	piece: Piece
	available: number
	message: string
}>() {}

export class InvalidPlacementError extends TaggedError("InvalidPlacementError")<{
	reason: string
	message: string
}>() {}

export class BoardGenerationError extends TaggedError("BoardGenerationError")<{
	reason: string
	message: string
}>() {}

export function invalidActionError(params: {
	action: string
	reason: string
	phase: string
}): InvalidActionError {
	return new InvalidActionError({ ...params, message: params.reason })
}

export function wrongPhaseError(expected: string, actual: string): WrongPhaseError {
	return new WrongPhaseError({
		expected,
		actual,
		message: `Expected phase "${expected}", but game is in "${actual}"`,
	})
}

export function notYourTurnError(playerId: string): NotYourTurnError {
	return new NotYourTurnError({
		playerId,
		message: "It is not your turn",
	})
}

export function insufficientResourcesError(
	needed: Partial<ResourceHand>,
	have: ResourceHand,
): InsufficientResourcesError {
	return new InsufficientResourcesError({
		needed,
		have,
		message: "Insufficient resources for this action",
	})
}

export function insufficientPiecesError(piece: Piece, available: number): InsufficientPiecesError {
	return new InsufficientPiecesError({
		piece,
		available,
		message: `No ${piece} pieces left in your supply (${available} remaining)`,
	})
}

export function invalidPlacementError(reason: string): InvalidPlacementError {
	return new InvalidPlacementError({ reason, message: reason })
}

export function boardGenerationError(reason: string): BoardGenerationError {
	return new BoardGenerationError({ reason, message: reason })
}

export type GameError =
	| InvalidActionError
	| WrongPhaseError
	| NotYourTurnError
	| InsufficientResourcesError
	| InsufficientPiecesError
	| InvalidPlacementError
	| BoardGenerationError
