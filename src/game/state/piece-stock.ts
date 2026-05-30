import type { PlayerState } from "./types"
import { insufficientPiecesError } from "@/errors/game"
import { pieceProductionKey, type Piece } from "../types"

/** True when piece. */
export function hasPiece(ps: PlayerState, piece: Piece): boolean {
	return ps.productionStock[pieceProductionKey(piece)] > 0
}

/** Consume piece. */
export function consumePiece(ps: PlayerState, piece: Piece): PlayerState {
	const key = pieceProductionKey(piece)
	return {
		...ps,
		productionStock: { ...ps.productionStock, [key]: ps.productionStock[key] - 1 },
	}
}

/** Piece stock. */
export function pieceStock(ps: PlayerState, piece: Piece): number {
	return ps.productionStock[pieceProductionKey(piece)]
}

/** Insufficient pieces for player. */
export function insufficientPiecesForPlayer(piece: Piece, ps: PlayerState) {
	return insufficientPiecesError(piece, pieceStock(ps, piece))
}

/** Return settlement piece. */
export function returnSettlementPiece(ps: PlayerState): PlayerState {
	const key = pieceProductionKey("settlement")
	return {
		...ps,
		productionStock: {
			...ps.productionStock,
			[key]: pieceStock(ps, "settlement") + 1,
		},
	}
}
