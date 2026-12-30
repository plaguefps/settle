import { SeatId } from "@settle/game-engine"
import { Array, Record, Schema } from "effect"

export const SeatColor = Schema.Literals(["red", "blue", "orange", "white"])

export type SeatColor = typeof SeatColor.Type

/** The color each seat of a room plays, the free ones too. No two seats share one. */
export const SeatColors = Schema.Record(SeatId, SeatColor).check(
	Schema.makeFilter(
		colors => Array.dedupe(Record.values(colors)).length === SeatId.literals.length,
	),
)

export type SeatColors = typeof SeatColors.Type

/** The colors in their usual order, which every room had before it drew its own. */
export const standardColors: SeatColors = { A: "red", B: "blue", C: "orange", D: "white" }
