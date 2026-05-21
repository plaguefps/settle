import type { Piece } from "@/game/types"
import { TaggedError } from "better-result"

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
