import type { Message } from "../src/message"
import type { OnlineModel } from "../src/online"
import type { Steps } from "@effect/ui/testing"
import { Story } from "@effect/ui/testing"
import { Array } from "effect"
import { AppNoDeps } from "../src/application"

/** A Command the page issued, as a Story's pending list holds it. */
export type Issued = Steps.Pending<Message>["command"]

/**
 * Sends `messages` to the page in order, starting from `start`, and returns
 * the Model they lead to with every Command they issued, oldest first. No
 * Command settles: each is kept pending, so the next message is not blocked.
 */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a fixture, called with both arguments.
export const fold = (start: OnlineModel, messages: ReadonlyArray<Message>) => {
	const s = Story.start(AppNoDeps, { origin: start.origin, code: start.code }).given(start)

	const commands = Array.flatMap(messages, message => {
		const seen = s.pending.length
		const issued = Array.map(Array.drop(s.send(message).pending, seen), ({ command }) => command)

		for (const command of issued) s.keepPending(command)

		return issued
	})

	return { model: s.model, commands }
}
