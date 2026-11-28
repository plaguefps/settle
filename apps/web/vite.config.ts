import { DevToolsVite } from "@effect/ui-devtools/node"
import { defineConfig } from "vite-plus"

export default defineConfig({
	publicDir: "../../public",
	plugins: [DevToolsVite.plugin({ dispatch: true })],
	// The plugin imports this from a virtual module, which Vite's dependency scan misses. Found
	// late, it reloads the first page a cold server serves.
	optimizeDeps: { include: ["@effect/ui-devtools"] },
	server: { host: "0.0.0.0", port: 5173 },
	preview: { host: "0.0.0.0", port: 5173 },
})
