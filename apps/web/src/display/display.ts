import { Context, Effect, Layer } from "effect"
import { KeyValueStore } from "effect/persistence"
import { Command, Component } from "effect/ui"
import { drawnStep, readScale, saveScale, ScaleChoice } from "./settings"

type DisplayService = {
	/** Draws the interface at `choice` from now on, and keeps it. */
	readonly setScale: (choice: ScaleChoice) => Effect.Effect<void>
}

/** How large the page is drawn. */
export class Display extends Context.Service<Display, DisplayService>()(
	"@settle/web/display/display",
) {}

/** Sets how large the interface is, and persists it. */
export class SetScale extends Command.Service<SetScale>()("display/SetScale", {
	args: { choice: ScaleChoice },
}) {}

export const displayCommands = SetScale.toLayer(
	Display.pipe(
		Effect.service,
		Effect.map(
			display =>
				({ choice }) =>
					display.setScale(choice).pipe(Effect.as(Component.noop)),
		),
	),
)

/** Writes the scale to `--scale`, which `style.css` draws the page by, before the first frame and as the window changes. */
export const browserDisplayLayer: Layer.Layer<Display, never, KeyValueStore.KeyValueStore> =
	Layer.effect(
		Display,
		Effect.gen(function* () {
			const kvs = yield* KeyValueStore.KeyValueStore

			let choice = yield* readScale

			const draw = () => {
				document.documentElement.style.setProperty(
					"--scale",
					drawnStep({ choice, matches: query => window.matchMedia(query).matches }),
				)
			}

			yield* Effect.acquireRelease(
				Effect.sync(() => {
					draw()
					window.addEventListener("resize", draw)
				}),
				() => Effect.sync(() => window.removeEventListener("resize", draw)),
			)

			return {
				setScale: next =>
					Effect.sync(() => {
						choice = next
						draw()
					}).pipe(
						Effect.andThen(saveScale(next)),
						Effect.provideService(KeyValueStore.KeyValueStore, kvs),
					),
			}
		}),
	)

/** Records every choice into `choices` in order, for play tests. */
export const recordingDisplayLayer = (choices: Array<ScaleChoice>): Layer.Layer<Display> =>
	Layer.succeed(Display, {
		setScale: choice =>
			Effect.sync(() => {
				choices.push(choice)
			}),
	})
