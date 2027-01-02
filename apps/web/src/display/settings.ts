import { Array, Effect, Option, Schema } from "effect"
import { KeyValueStore } from "effect/persistence"

/** How many times its usual size the interface can be drawn, smallest first. */
export const ScaleStep = Schema.Literals(["0.9", "1", "1.25", "1.5", "1.75", "2", "2.5"])

export type ScaleStep = typeof ScaleStep.Type

/** How large the player wants the interface: a step, or whatever suits the window. */
export const ScaleChoice = Schema.Literals(["auto", ...ScaleStep.literals])

export type ScaleChoice = typeof ScaleChoice.Type

export const standardScale: ScaleChoice = "auto"

export const factorOf = (step: ScaleStep) => Number(step)

/** Where the `laptop` variant of `style.css` ends. Media queries see the window and not the scale, so every step starts past it. */
const fullTable = 1341

/**
 * The least window in which nothing on the table touches at the usual size, whoever plays and whatever they hold:
 * any narrower, and the dice reach the Trade button; any lower, and the hand leaves the window.
 * The layout depends on the window divided by the scale alone, so a step needs this much times itself.
 * `nothingTouches` in `verify-rooms.mjs` checks it in a browser.
 */
const least = { width: 1400, height: 620 }

/** The window the usual size is at its best in, which a larger one leaves when `auto` chooses it. */
const ideal = { width: 1536, height: 740 }

/** The window height at which the board is as wide as the table lets it be, less what lies above and below it. */
const board = { height: 855, around: 264 }

const roomFor = (width: number, height: number) =>
	`(width >= ${width}px) and (height >= ${height}px)`

/** Whether a window has room for the interface at `step`, as a media query. The smallest step is the best there is for a low window. */
export const fitsQuery = (step: ScaleStep) =>
	step === "0.9"
		? `(width >= ${fullTable}px)`
		: roomFor(least.width * factorOf(step), least.height * factorOf(step))

/** Whether `auto` may take `step`. It takes a larger one only where that leaves the board no smaller. */
const suitsQuery = (step: ScaleStep) =>
	factorOf(step) <= 1
		? fitsQuery(step)
		: roomFor(
				ideal.width * factorOf(step),
				Math.max(ideal.height * factorOf(step), board.height + board.around * factorOf(step)),
			)

type DrawnInput = {
	readonly choice: ScaleChoice
	/** Whether the window matches a media query. */
	readonly matches: (query: string) => boolean
}

/** The step the interface is drawn at: the chosen one, or the largest below it the window has room for. A small window has layouts of its own, at the usual size. */
export const drawnStep = ({ choice, matches }: DrawnInput): ScaleStep =>
	Array.findLast(
		ScaleStep.literals,
		step =>
			(choice === "auto" || factorOf(step) <= factorOf(choice)) &&
			matches(choice === "auto" ? suitsQuery(step) : fitsQuery(step)),
	).pipe(Option.getOrElse(() => "1" as const))

const storageKey = "settle:scale"

/** Reads the player's choice. Whatever cannot be read counts as never chosen. */
export const readScale: Effect.Effect<ScaleChoice, never, KeyValueStore.KeyValueStore> = Effect.gen(
	function* () {
		const kvs = yield* KeyValueStore.KeyValueStore

		return yield* KeyValueStore.toSchemaStore(kvs, ScaleChoice)
			.get(storageKey)
			.pipe(
				Effect.map(Option.getOrElse(() => standardScale)),
				Effect.orElseSucceed(() => standardScale),
			)
	},
)

export const saveScale = (choice: ScaleChoice) =>
	Effect.flatMap(KeyValueStore.KeyValueStore, kvs =>
		KeyValueStore.toSchemaStore(kvs, ScaleChoice).set(storageKey, choice),
	).pipe(Effect.ignore)
