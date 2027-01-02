import { TurnAttempt } from "@settle/game-engine"
import { Array, Effect, Layer, Predicate, Schema } from "effect"
import { FetchHttpClient } from "effect/http"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { Message } from "../../src/app/message"
import { AppModel } from "../../src/app/root"
import { audioCommands, silentAudioLayer } from "../../src/audio/player"
import { appView } from "../../src/components/layout/app-page"
import { displayCommands, recordingDisplayLayer } from "../../src/display/display"

const TableEvents = UiSchema.TaggedEnum({ Attempted: { attempt: TurnAttempt } })

/**
 * The page's own view of one Model, with its draft components running. It
 * reports each turn attempt in place of the page's update, so a test reads what
 * the page would send. A test shows another view by setting a new Model.
 */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a component is called with the parent's h, as Effect UI defines it.
const Table = Html.component({
	name: "Table",
	props: Schema.Struct({ model: AppModel }),
	model: Schema.Struct({}),
	message: Message,
	events: TableEvents,
}).make({
	init: () => ({}),
	update: ($, message) =>
		message._tag === "AttemptedTurn"
			? $.emit(TableEvents.Attempted({ attempt: message.attempt }))
			: $.model,
	view: h => appView(h.props.model, h),
})

/** The host element's id, as the test host stores it. */
const idOf = (element: Element) =>
	Predicate.hasProperty(element, "attrs") &&
	Predicate.hasProperty(element.attrs, "id") &&
	Predicate.isString(element.attrs.id)
		? element.attrs.id
		: ""

/** A page on the test host, driven by `steps`. */
export type TablePlay = {
	readonly page: HtmlPlay.HtmlPlay<
		{},
		Message,
		typeof TableEvents.Type,
		{ readonly model: AppModel }
	>
	/** The turn attempts the page would have sent, oldest first. */
	readonly attempts: () => ReadonlyArray<TurnAttempt>
	/** The ids of the elements that took focus, oldest first. */
	readonly focused: () => ReadonlyArray<string>
	/** Shows `next` in place of the Model on screen, as the page does when a view arrives. */
	readonly show: (next: AppModel) => void
}

/** Plays the page's own view of `model`, children included, and runs `steps` on it. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a fixture, called with both arguments.
export const playTable = <E>(
	model: AppModel,
	steps: (table: TablePlay) => Effect.Effect<void, E>,
) => {
	const focused: Array<string> = []

	const host = Layer.succeed(Html.Host, {
		focus: element => {
			focused.push(idOf(element))
		},
		blur: () => {},
		scrollIntoView: () => {},
		measure: () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }),
		select: () => {},
		requestSubmit: () => false,
		showPicker: () => false,
	})

	return Effect.gen(function* () {
		const page = yield* HtmlPlay.make(Table, { model })

		yield* steps({
			page,
			attempts: () => Array.map(page.root.emitted, ({ attempt }) => attempt),
			focused: () => focused,
			show: next => page.root.setProps({ model: next }),
		})
	}).pipe(
		Effect.scoped,
		Effect.provide([
			TestHost.layer(),
			host,
			audioCommands.pipe(Layer.provide(silentAudioLayer)),
			displayCommands.pipe(Layer.provide(recordingDisplayLayer([]))),
			// The front page asks for the account. A table never shows that page.
			FetchHttpClient.layer,
		]),
		Effect.runPromise,
	)
}
