import { BrowserKeyValueStore, BrowserSocket, Clipboard } from "@effect/platform-browser"
import { Effect, Layer, Option } from "effect"
import { FetchHttpClient } from "effect/http"
import { BrowserHost } from "effect/ui/html"
import { codeOf } from "./app/application"
import { browserAudioLayer } from "./audio/player"
import { readSound } from "./audio/settings"
import { Shell } from "./components/layout/shell"
import { browserDisplayLayer } from "./display/display"
import { readScale } from "./display/settings"
import "./style.css"

const platform = Layer.mergeAll(
	FetchHttpClient.layer,
	Clipboard.layer,
	BrowserSocket.layerWebSocketConstructor,
	BrowserKeyValueStore.layerLocalStorage,
)

/** The error a failed sign-in left in the address, which a reload must not show again. */
const takeSignInError = Effect.sync(() => {
	const address = new URL(window.location.href)
	const error = Option.fromNullishOr(address.searchParams.get("error"))

	if (Option.isSome(error)) window.history.replaceState(window.history.state, "", address.pathname)

	return error
})

const Game = Effect.all(
	{ sound: readSound, scale: readScale, signInError: takeSignInError },
	{ concurrency: 1 },
).pipe(
	Effect.map(({ sound, scale, signInError }) =>
		BrowserHost.mount(
			Shell,
			{
				origin: window.location.origin,
				code: codeOf(window.location.pathname),
				sound,
				scale,
				signInError,
			},
			document.getElementById("root")!,
		),
	),
	Layer.unwrap,
	Layer.provide(browserAudioLayer),
)

/** Loaded on its own, so that a game never waits for sixty badges. */
const Achievements = Effect.promise(() => import("./components/pages/achievements")).pipe(
	Effect.map(({ AchievementsPage }) =>
		BrowserHost.mount(AchievementsPage, {}, document.getElementById("root")!),
	),
	Layer.unwrap,
)

const Main = /^\/achievements\/?$/.test(window.location.pathname) ? Achievements : Game

Main.pipe(
	// It sets the scale of either page before that page is drawn.
	Layer.provide(browserDisplayLayer),
	Layer.provide(platform),
	Layer.launch,
	Effect.runFork,
)
