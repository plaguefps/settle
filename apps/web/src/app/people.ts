import type { SeatId } from "@settle/game-engine"
import { type RoomCode, roomPaths, type RoomSnapshot } from "@settle/protocol"
import { Array, Option } from "effect"
import { type Names, namesOf } from "../lib/wording"

/** Who sits at the table: what each seat is called, and where its player's picture is. */
export type People = {
	readonly names: Names
	/** Whether a seat goes by its player's name, which may be long. */
	readonly isNamed: (seat: SeatId) => boolean
	/** Whether its player is signed in to an account, whose name they chose themselves. */
	readonly isSignedIn: (seat: SeatId) => boolean
	/** None for a guest or a bot, whom the seat's colour alone marks. */
	readonly picture: (seat: SeatId) => Option.Option<string>
}

/**
 * What the game log calls each seat. A signed-in player reads their name in their own log too, and
 * a guest, whose name was drawn for them, reads "You".
 */
export const logNames =
	(viewer: SeatId) =>
	({ names, isSignedIn }: People): Names =>
	seat =>
		seat === viewer && !isSignedIn(seat) ? "You" : names(seat)

type PeopleOfInput = Pick<RoomSnapshot, "profiles"> & { readonly code: Option.Option<RoomCode> }

export const peopleOf = ({ code, profiles }: PeopleOfInput): People => ({
	names: namesOf(profiles),
	isNamed: seat => Array.some(profiles, profile => profile.seat === seat),
	isSignedIn: seat => Array.some(profiles, profile => profile.seat === seat && !profile.guest),
	picture: seat =>
		Option.gen(function* () {
			const { avatar } = yield* Array.findFirst(profiles, profile => profile.seat === seat)

			return roomPaths.avatar(yield* code, yield* avatar)
		}),
})
