import { Clipboard } from "@effect/platform-browser"
import { Runtime } from "foldkit"
import { initApp, managedResources, subscriptions, updateApp, viewApp } from "./application"
import { registerBoardElement } from "./board-element"
import { Message } from "./message"
import { OnlineModel } from "./online"
import "./style.css"

registerBoardElement()

Runtime.run(
	Runtime.makeApplication({
		Model: OnlineModel,
		init: initApp,
		update: updateApp,
		view: viewApp,
		routing: {
			onUrlRequest: request => Message.RequestedUrl({ request }),
			onUrlChange: url => Message.ChangedUrl({ url }),
		},
		// oxlint-disable-next-line effecttsgo/unstable-api-usage -- the browser Clipboard layer is marked unstable at 4.1.4.
		resources: Clipboard.layer,
		managedResources,
		subscriptions,
		container: document.getElementById("root"),
		devTools: { Message },
	}),
)
