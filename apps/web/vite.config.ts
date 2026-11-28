import { DevToolsVite } from "@effect/ui-devtools/node"
import { defineConfig } from "vite-plus"

export default defineConfig({
	publicDir: "../../public",
	plugins: [DevToolsVite.plugin({ dispatch: true })],
	server: { host: "0.0.0.0", port: 5173 },
	preview: { host: "0.0.0.0", port: 5173 },
})
