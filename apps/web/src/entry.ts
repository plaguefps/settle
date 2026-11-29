import { BrowserSocket, Clipboard } from "@effect/platform-browser"
import { BrowserHost } from "@effect/ui/html"
import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { App, codeOf } from "./app/application"
import { registerBoardElement } from "./canvas/board-element"
import "./style.css"

registerBoardElement()

const Main = BrowserHost.mount(
	App,
	{ origin: window.location.origin, code: codeOf(window.location.pathname) },
	document.getElementById("root")!,
).pipe(
	Layer.provide([FetchHttpClient.layer, Clipboard.layer, BrowserSocket.layerWebSocketConstructor]),
)

Layer.launch(Main).pipe(Effect.runFork)
