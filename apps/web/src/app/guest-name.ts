import { guestNameLimit, type GuestNameProblem } from "@settle/protocol"
import { Match } from "effect"

/** What to tell a guest who typed something that is no name. */
export const problemText = (problem: GuestNameProblem) =>
	Match.value(problem).pipe(
		Match.when("empty", () => "Type a name first."),
		Match.when("too-long", () => `Use at most ${guestNameLimit} characters.`),
		Match.when("number-sign", () => "Leave out the #. The room adds a number itself."),
		Match.when("reserved", () => "The table uses that name already."),
		Match.exhaustive,
	)
