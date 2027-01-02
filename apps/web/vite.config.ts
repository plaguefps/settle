import { DevToolsVite } from "@effect/ui-devtools/node"
import tailwindcss from "@tailwindcss/vite"
import { defineConfig } from "vite-plus"
import { freePort, recordServer } from "../../tools/devtools/servers.mjs"

const devTools = await freePort()

export default defineConfig({
	publicDir: "../../public",
	plugins: [
		tailwindcss(),
		DevToolsVite.plugin({ dispatch: true, port: devTools }),
		{
			name: "settle-devtools-record",
			apply: (_, { command, isPreview }) =>
				command === "serve" && isPreview !== true && !("VITEST" in process.env),
			configureServer: () => recordServer(devTools),
		},
	],
	// The plugin imports this from a virtual module, which Vite's dependency scan misses. Found
	// late, it reloads the first page a cold server serves.
	optimizeDeps: { include: ["@effect/ui-devtools"] },
	server: { host: "0.0.0.0", port: 5173 },
	preview: { host: "0.0.0.0", port: 5173 },
})
