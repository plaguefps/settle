import { BrowserKeyValueStore, BrowserSocket, Clipboard } from "@effect/platform-browser"
import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { BrowserHost } from "effect/ui/html"
import { codeOf } from "./app/application"
import { browserAudioLayer, readMuted } from "./audio/player"
import { Shell } from "./components/layout/shell"
import { leavingSheetsLayer } from "./components/ui/leaving-sheets"
import "./style.css"

const platform = Layer.mergeAll(
	FetchHttpClient.layer,
	Clipboard.layer,
	BrowserSocket.layerWebSocketConstructor,
	BrowserKeyValueStore.layerLocalStorage,
)

const Main = readMuted.pipe(
	Effect.map(muted =>
		BrowserHost.mount(
			Shell,
			{ origin: window.location.origin, code: codeOf(window.location.pathname), muted },
			document.getElementById("root")!,
		),
	),
	Layer.unwrap,
	Layer.provide(browserAudioLayer),
	Layer.provide(platform),
)

Main.pipe(Layer.merge(leavingSheetsLayer(document)), Layer.launch, Effect.runFork)
