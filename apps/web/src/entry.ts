import { BrowserSocket, Clipboard } from "@effect/platform-browser"
import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { BrowserHost } from "effect/ui/html"
import { App, codeOf } from "./app/application"
import { browserAudioLayer, readInitialMuted } from "./audio/player"
import "./style.css"

const Main = BrowserHost.mount(
	App,
	{
		origin: window.location.origin,
		code: codeOf(window.location.pathname),
		muted: readInitialMuted(),
	},
	document.getElementById("root")!,
).pipe(
	Layer.provide([
		FetchHttpClient.layer,
		Clipboard.layer,
		BrowserSocket.layerWebSocketConstructor,
		browserAudioLayer.pipe(Layer.provide(FetchHttpClient.layer)),
	]),
)

Layer.launch(Main).pipe(Effect.runFork)
