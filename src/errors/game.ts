import type { WireError } from "@/errors/serialize"
import type { Piece, Resource } from "@/game/types"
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

/** Human-readable message for game errors received over the wire (e.g. WebSocket). */
export function formatGameWireError(error: WireError | null): string | null {
	if (!error) return null

	if (error.tag === "InsufficientResourcesError") {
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

	if (error.tag === "InsufficientPiecesError") {
		const { piece, available } = error
		if (isPiece(piece) && typeof available === "number") {
			return `No ${piece} pieces left in your supply (${available} remaining)`
		}
	}

	if (typeof error.message === "string") return error.message
	if (typeof error.reason === "string") return error.reason
	return error.tag
}

export class InvalidActionError extends TaggedError("InvalidActionError")<{
	action: string
	reason: string
	phase: string
}>() {}

export class WrongPhaseError extends TaggedError("WrongPhaseError")<{
	expected: string
	actual: string
}>() {}

export class NotYourTurnError extends TaggedError("NotYourTurnError")<{
	playerId: string
}>() {}

export class InsufficientResourcesError extends TaggedError("InsufficientResourcesError")<{
	needed: Record<string, number>
	have: Record<string, number>
}>() {}

export class InsufficientPiecesError extends TaggedError("InsufficientPiecesError")<{
	piece: Piece
	available: number
}>() {}

export class InvalidPlacementError extends TaggedError("InvalidPlacementError")<{
	reason: string
}>() {}

export class BoardGenerationError extends TaggedError("BoardGenerationError")<{
	reason: string
}>() {}

export type GameError =
	| InvalidActionError
	| WrongPhaseError
	| NotYourTurnError
	| InsufficientResourcesError
	| InsufficientPiecesError
	| InvalidPlacementError
	| BoardGenerationError
