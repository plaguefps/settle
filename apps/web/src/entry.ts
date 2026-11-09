import { Runtime } from "foldkit"
import { Message, ModelSchema, init, update } from "./main"
import { view } from "./view"
import "./style.css"

Runtime.run(
	Runtime.makeApplication({
		Model: ModelSchema,
		init,
		update,
		view,
		container: document.getElementById("root"),
		devTools: { Message },
	}),
)
