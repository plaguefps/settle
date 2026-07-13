import { existsSync } from "node:fs"
import { cloudflare } from "@cloudflare/vite-plugin"
import babel from "@rolldown/plugin-babel"
import tailwindcss from "@tailwindcss/vite"
import { devtools } from "@tanstack/devtools-vite"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import viteReact, { reactCompilerPreset } from "@vitejs/plugin-react"
import agents from "agents/vite"
import dotenv from "dotenv"
import { defineConfig } from "vite"

if (existsSync(".dev.vars")) {
	dotenv.config({ path: ".dev.vars" })
}

export default defineConfig(({ command }) => {
	const betterAuthURL = process.env.BETTER_AUTH_URL?.replace(/\/$/, "")

	if (command === "build" && !betterAuthURL) {
		throw new Error(
			"BETTER_AUTH_URL must be set for production builds (e.g. BETTER_AUTH_URL=https://your.domain bun run build).",
		)
	}

	return {
		define: {
			"import.meta.env.BETTER_AUTH_URL": JSON.stringify(betterAuthURL ?? "http://localhost:3000"),
		},
		resolve: { tsconfigPaths: true },
		plugins: [
			agents(),
			devtools(),
			cloudflare({ viteEnvironment: { name: "ssr" } }),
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
