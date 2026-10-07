import { existsSync } from "node:fs"
import babel from "@rolldown/plugin-babel"
import tailwindcss from "@tailwindcss/vite"
import { devtools } from "@tanstack/devtools-vite"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import viteReact, { reactCompilerPreset } from "@vitejs/plugin-react"
import agents from "agents/vite"
import dotenv from "dotenv"
import { defineConfig } from "vite"

export default defineConfig(({ command }) => {
	// Local client bake-in from `.dev.vars`. Builds read `BETTER_AUTH_URL` from the process.
	if (command !== "build" && existsSync(".dev.vars")) {
		dotenv.config({ path: ".dev.vars" })
	}

	const betterAuthURL = process.env.BETTER_AUTH_URL?.replace(/\/$/, "")

	if (command === "build" && !betterAuthURL) {
		throw new Error("BETTER_AUTH_URL must be set for production builds.")
	}

	return {
		define: {
			"import.meta.env.BETTER_AUTH_URL": JSON.stringify(betterAuthURL ?? "http://localhost:3000"),
		},
		resolve: { tsconfigPaths: true },
		server: {
			// Alchemy's local Durable Object sqlite lives under `.alchemy`. Watching
			// those files reloads the page on every lobby write.
			watch: {
				ignored: ["**/.alchemy/**"],
			},
		},
		plugins: [
			agents(),
			devtools(),
			tailwindcss(),
			tanstackStart({
				router: {
					entry: "frontend/router",
					routesDirectory: "frontend/routes",
					generatedRouteTree: "frontend/routeTree.gen.ts",
				},
			}),
			viteReact(),
			babel({ presets: [reactCompilerPreset()] }),
		],
	}
})
