import { DevToolsVite } from "@effect/ui-devtools/node"
import { defineConfig } from "vite-plus"

export default defineConfig({
	publicDir: "../../public",
	// Hot reload stays off: it would restore the Model, and its join epoch, across a full reload.
	plugins: [DevToolsVite.plugin({ hot: false })],
	server: { host: "0.0.0.0", port: 5173 },
	preview: { host: "0.0.0.0", port: 5173 },
})
