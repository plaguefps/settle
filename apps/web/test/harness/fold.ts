import type { Message } from "../../src/app/message"
import type { AppModel } from "../../src/app/root"
import type { Command } from "effect/ui"
import { Array, Option } from "effect"
import { AppNoDeps } from "../../src/app/application"

type Next = ReturnType<typeof AppNoDeps.update>

/** A Command the page's update issued. Nothing runs it. */
export type Issued = Exclude<Next["commands"][number], Command.Interrupt>

const issued = (command: Next["commands"][number]): Issued => {
	// The page issues no Interrupt. Throwing keeps one from dropping out of the list unseen.
	if (command._tag === "Interrupt") throw new Error(`The page interrupted ${command.name}`)

	return command
}

/**
 * Runs the page's update on `messages` in order, starting from `start`, and
 * returns the Model they lead to with every Command they issued, oldest first.
 */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a fixture, called with both arguments.
export const fold = (start: AppModel, messages: ReadonlyArray<Message>) =>
	Array.reduce(
		messages,
		{ model: start, commands: Array.empty<Issued>() },
		({ model, commands }, message) => {
			const next = AppNoDeps.update(model, message, {
				origin: model.origin,
				code: model.code,
				sound: model.sound,
				scale: model.scale,
				signInError: Option.none(),
			})

			return { model: next.model, commands: [...commands, ...Array.map(next.commands, issued)] }
		},
	)
