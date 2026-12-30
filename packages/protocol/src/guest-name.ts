import { Match, Option, pipe, Result, Schema, String as Str } from "effect"

/** `name` without what could garble the words around it. */
export const cleanName = (name: string) =>
	pipe(
		name,
		// Line breaks, and marks that are invisible or turn the text around.
		Str.replaceAll(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " "),
		Str.replaceAll(/\p{Cf}/gu, ""),
		// Accents piled up until they cover the lines above and below.
		Str.replaceAll(/(\p{M}{2})\p{M}+/gu, "$1"),
		Str.replaceAll(/\s+/gu, " "),
		Str.trim,
	)

/** A guest's own words for themselves: clean, and without letters that show nothing. */
const cleanGuestName = (text: string) =>
	cleanName(Str.replaceAll(/[\p{Default_Ignorable_Code_Point}\p{Cs}\u2800]/gu, "")(text))

/** The longest name a guest may choose, in UTF-16 code units, as an input counts them. */
export const guestNameLimit = 16

/** The words a table uses for its seats, which would pass for a bot or for the reader. */
const reserved = /^(?:you|red|blue|orange|white)$/i

/** Why a text is no name for a guest. */
export type GuestNameProblem = "empty" | "too-long" | "number-sign" | "reserved"

const problemOf = (name: string): Option.Option<GuestNameProblem> =>
	Match.value(name).pipe(
		Match.when(Str.isEmpty, () => Option.some("empty" as const)),
		Match.when(
			name => name.length > guestNameLimit,
			() => Option.some("too-long" as const),
		),
		// It sets the name apart from the number the room adds to it.
		Match.when(Str.includes("#"), () => Option.some("number-sign" as const)),
		Match.when(
			name => reserved.test(name),
			() => Option.some("reserved" as const),
		),
		Match.orElse(() => Option.none()),
	)

/** The name a guest chose, without the number the room adds to it. */
export const GuestName = Schema.String.check(
	Schema.makeFilter(
		(name: string) => name === cleanGuestName(name) && Option.isNone(problemOf(name)),
	),
)

export type GuestName = typeof GuestName.Type

/** The name in what a guest typed, or what is wrong with it. */
export const guestNameIn = (text: string): Result.Result<GuestName, GuestNameProblem> => {
	const name = cleanGuestName(text)

	return Option.match(problemOf(name), {
		onNone: () => Result.succeed(name),
		onSome: problem => Result.fail(problem),
	})
}

/** The part of a seated guest's name that they chose: `Bob` of `Bob#1234`. */
export const chosenPart = Str.replace(/#\d{4}$/, "")
