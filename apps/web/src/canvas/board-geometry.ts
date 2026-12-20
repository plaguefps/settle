import type { Board, LatticePoint } from "@settle/game-model"

/** The board's drawing area in board units. The lattice origin is at its centre. */
export const boardSize = { width: 720, height: 660 } as const

export const projectLattice = (point: LatticePoint) => ({
	x: (Math.sqrt(3) / 2) * 58 * point.x,
	y: 29 * point.y,
})

export const hexCenter = (hex: Board["hexes"][number]) =>
	projectLattice({ x: 2 * hex.axial.q + hex.axial.r, y: 3 * hex.axial.r })
