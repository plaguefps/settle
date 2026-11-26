import { Clipboard } from "@effect/platform-browser"
import { BrowserHost } from "@effect/ui/html"
import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { App, codeOf } from "./application"
import { registerBoardElement } from "./board-element"
import "./style.css"

registerBoardElement()

const Main = BrowserHost.mount(
	App,
	{ origin: window.location.origin, code: codeOf(window.location.pathname) },
	document.getElementById("root")!,
).pipe(
	// oxlint-disable-next-line effecttsgo/unstable-api-usage -- the browser Clipboard layer is marked unstable at 4.1.4.
	Layer.provide([FetchHttpClient.layer, Clipboard.layer]),
)

Layer.launch(Main).pipe(Effect.runFork)
