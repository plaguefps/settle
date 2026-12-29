import type { SeatId } from "@settle/game-engine"
import { type RoomCode, roomPaths, type RoomSnapshot } from "@settle/protocol"
import { Array, Option } from "effect"
import { type Names, namesOf } from "../lib/wording"

/** Who sits at the table: what each seat is called, and where its player's picture is. */
export type People = {
	readonly names: Names
	/** Whether a seat goes by its player's name, which may be long. */
	readonly isNamed: (seat: SeatId) => boolean
	/** None for a guest or a bot, whom the seat's colour alone marks. */
	readonly picture: (seat: SeatId) => Option.Option<string>
}

/**
 * What the game log calls each seat. A player with a name reads it in their own log too, and a
 * guest or a bot goes by its colour, but for the guest who reads it.
 */
export const logNames =
	(viewer: SeatId) =>
	({ names, isNamed }: People): Names =>
	seat =>
		seat === viewer && !isNamed(seat) ? "You" : names(seat)

type PeopleOfInput = Pick<RoomSnapshot, "profiles"> & { readonly code: Option.Option<RoomCode> }

export const peopleOf = ({ code, profiles }: PeopleOfInput): People => ({
	names: namesOf(profiles),
	isNamed: seat => Array.some(profiles, profile => profile.seat === seat),
	picture: seat =>
		Option.gen(function* () {
			const { avatar } = yield* Array.findFirst(profiles, profile => profile.seat === seat)

			return roomPaths.avatar(yield* code, yield* avatar)
		}),
})
