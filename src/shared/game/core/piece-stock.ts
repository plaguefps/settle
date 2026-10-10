import type { PlayerState } from "@/shared/game/protocol/state/game"
import { pieceProductionKey, type Piece } from "@/shared/game/types"

export function hasPiece(ps: PlayerState, piece: Piece): boolean {
	return ps.productionStock[pieceProductionKey(piece)] > 0
}

export function consumePiece(ps: PlayerState, piece: Piece): PlayerState {
	const key = pieceProductionKey(piece)
	return {
		...ps,
		productionStock: { ...ps.productionStock, [key]: ps.productionStock[key] - 1 },
	}
}

export function pieceStock(ps: PlayerState, piece: Piece): number {
	return ps.productionStock[pieceProductionKey(piece)]
}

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
