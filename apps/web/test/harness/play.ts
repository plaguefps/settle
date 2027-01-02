import type * as Socket from "effect/socket/Socket"
import { Clipboard } from "@effect/platform-browser"
import { Config, Effect, Layer, Schema } from "effect"
import { FetchHttpClient } from "effect/http"
import { WebSocketConstructor } from "effect/socket/Socket"
import { Html } from "effect/ui/html"
import { Toaster } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vite-plus/test"
import { recordingAudioLayer, type AudioEvent } from "../../src/audio/player"
import { recordingDisplayLayer } from "../../src/display/display"
import { type ScaleChoice } from "../../src/display/settings"

const isIdentified = Schema.is(Schema.Struct({ attrs: Schema.Struct({ id: Schema.String }) }))

const unused = () => {
	// The page only focuses. Another host call is one no Play has scripted.
	throw new Error("The Play's host only records focus")
}

type BrowserInput = {
	readonly fetch: typeof globalThis.fetch
	readonly dial: (url: string) => Socket.WebSocketLike
	readonly focused: Array<string>
	readonly sounds: Array<AudioEvent>
	readonly scales: Array<ScaleChoice>
}

/** The browser one tab runs in: `focused` gets the id of each rendered element the page focuses. */
export const browser = ({ fetch, dial, focused, sounds, scales }: BrowserInput) =>
	Layer.mergeAll(
		FetchHttpClient.layer.pipe(Layer.provideMerge(Layer.succeed(FetchHttpClient.Fetch, fetch))),
		Clipboard.layer,
		Toaster.layer,
		recordingAudioLayer(sounds),
		recordingDisplayLayer(scales),
		Layer.succeed(Html.Host, {
			focus: element => {
				focused.push(isIdentified(element) ? element.attrs.id : "an element without an id")
			},
			blur: unused,
			scrollIntoView: unused,
			measure: unused,
			select: unused,
			requestSubmit: unused,
			showPicker: unused,
		}),
		Layer.succeed(WebSocketConstructor, dial),
	)

export const byId = (id: string) => Locator.attr("id", id)

/** Runs `act` outside the page, such as a socket event, and everything it causes inside. */
export const happens = (act: () => void) => Effect.sync(act).pipe(Effect.andThen(TestHost.settle))

type NamedFlush = readonly [name: string, flush: TestHost.Flush]

const primaryFlush: NamedFlush = ["in turn", "queued"]

/** All render flush schedules, exercised on full sweeps (`SETTLE_TEST_SWEEP=full`). */
export const allFlushes: ReadonlyArray<NamedFlush> = [
	primaryFlush,
	["first", "first"],
	["last", "last"],
	["at seed 1", { seed: 1 }],
	["at seed 2", { seed: 2 }],
]

const fullSweep =
	Config.String("SETTLE_TEST_SWEEP").pipe(
		Config.withDefault("pr"),
		Effect.orElseSucceed(() => "pr"),
		Effect.runSync,
	) === "full"

/**
 * A browser renders between whatever work arrives, so full sweeps run every schedule.
 * Local runs and PRs default to the primary `queued` schedule to keep feedback fast.
 */
export const flushes: ReadonlyArray<NamedFlush> = fullSweep ? allFlushes : [primaryFlush]

type EveryFlushInput = {
	readonly name: string
	readonly flushes: ReadonlyArray<NamedFlush>
	readonly run: (flush: TestHost.Flush) => Promise<void>
}

/** One test per render flush in `flushes`. */
export const everyFlush = ({ name, flushes, run }: EveryFlushInput) =>
	describe(name, () => {
		it.each(flushes)("rendering %s", (_, flush) => run(flush))
	})
