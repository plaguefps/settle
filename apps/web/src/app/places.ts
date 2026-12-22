import { type SeatId } from "@settle/game-engine"
import { Array, Option } from "effect"

/** Where a seat is on this player's screen: their own side is nearest, and the others are round the board. */
export type Place = "mine" | "west" | "north" | "east"

const round = ["mine", "west", "north", "east"] as const satisfies ReadonlyArray<Place>

export type Placed = { readonly seat: SeatId; readonly place: Place }

/**
 * Every seat's place at `viewer`'s table, theirs first. The rest follow in
 * turn order, so play goes round the board the same way on every screen.
 */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- the viewer and the seats are one question.
export const placesFor = (viewer: SeatId, seats: ReadonlyArray<SeatId>): ReadonlyArray<Placed> => {
	const from = Option.getOrElse(
		Array.findFirstIndex(seats, seat => seat === viewer),
		() => 0,
	)

	const turns: ReadonlyArray<SeatId> = Array.appendAll(
		Array.drop(seats, from),
		Array.take(seats, from),
	)

	return Array.zipWith(turns, round, (seat, place) => ({ seat, place }))
}
