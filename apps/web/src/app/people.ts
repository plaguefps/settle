import type { SeatId } from "@settle/game-engine"
import { type RoomCode, roomPaths, type RoomSnapshot, type SeatColor } from "@settle/protocol"
import { Array, Option } from "effect"
import robot from "../art/robot.svg"
import { type Names, namesOf, shortNamesOf } from "../lib/wording"

/** Who sits at the table: what each seat is called, and where the picture of its player or bot is. */
export type People = {
	readonly names: Names
	/** The same with long names cut short, for a sentence or a button with other words in it. */
	readonly shortNames: Names
	readonly color: (seat: SeatId) => SeatColor
	/** Whether a seat goes by its player's name, which may be long. */
	readonly isNamed: (seat: SeatId) => boolean
	/** Whether its player is signed in to an account, whose name the log then uses for them as well. */
	readonly isSignedIn: (seat: SeatId) => boolean
	/** A robot for a bot. None for a guest, whom the seat's colour alone marks. */
	readonly picture: (seat: SeatId) => Option.Option<string>
}

/**
 * What the game log calls each seat. A signed-in player reads their name in their own log too, and
 * a guest reads "You".
 */
export const logNames =
	(viewer: SeatId) =>
	({ names, isSignedIn }: Pick<People, "names" | "isSignedIn">): Names =>
	seat =>
		seat === viewer && !isSignedIn(seat) ? "You" : names(seat)

type PeopleOfInput = Pick<RoomSnapshot, "profiles" | "colors" | "bots"> & {
	readonly code: Option.Option<RoomCode>
}

export const peopleOf = ({ code, profiles, colors, bots }: PeopleOfInput): People => ({
	names: namesOf({ profiles, colors }),
	shortNames: shortNamesOf({ profiles, colors }),
	color: seat => colors[seat],
	isNamed: seat => Array.some(profiles, profile => profile.seat === seat),
	isSignedIn: seat => Array.some(profiles, profile => profile.seat === seat && !profile.guest),
	picture: seat =>
		bots.includes(seat)
			? Option.some(robot)
			: Option.gen(function* () {
					const { avatar } = yield* Array.findFirst(profiles, profile => profile.seat === seat)

					return roomPaths.avatar(yield* code, yield* avatar)
				}),
})
