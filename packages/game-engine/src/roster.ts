import type { SeatId } from "./setup"
import { Schema } from "effect"

export const SeatColor = Schema.Literals(["red", "blue", "orange", "white"])

type RosterSeat = {
	readonly id: SeatId
	readonly color: typeof SeatColor.Type
}

export const seats = [
	{ id: "A", color: "red" },
	{ id: "B", color: "blue" },
	{ id: "C", color: "orange" },
	{ id: "D", color: "white" },
] satisfies ReadonlyArray<RosterSeat>
