import { existsSync } from "node:fs"
import cloudflare from "@alchemy.run/cloudflare-runtime/vite"
import babel from "@rolldown/plugin-babel"
import tailwindcss from "@tailwindcss/vite"
import { devtools } from "@tanstack/devtools-vite"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import viteReact, { reactCompilerPreset } from "@vitejs/plugin-react"
import agents from "agents/vite"
import dotenv from "dotenv"
import { defineConfig } from "vite"

/** Public workers.dev host. Keep in sync with `PUBLIC_AUTH_URL` in alchemy.run.ts. */
const PRODUCTION_AUTH_URL = "https://settle.plague.workers.dev"

export default defineConfig(({ command }) => {
	// Local client bake-in from `.dev.vars`. An explicit BETTER_AUTH_URL wins;
	// production builds otherwise bake the public workers.dev host.
	if (command !== "build" && existsSync(".dev.vars")) {
		dotenv.config({ path: ".dev.vars" })
	}

	const betterAuthURL =
		process.env.BETTER_AUTH_URL?.replace(/\/$/, "") ||
		(command === "build" ? PRODUCTION_AUTH_URL : undefined)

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
			// `alchemy dev` / `alchemy deploy` inject their own copy and set this.
			// A second instance fights that one (two workerd runtimes in dev).
			process.env.ALCHEMY_CLOUDFLARE_VITE_INJECTED === "1"
				? null
				: cloudflare({
						main: "src/backend/server.ts",
						compatibilityDate: "2026-07-13",
						compatibilityFlags: ["nodejs_compat"],
					}),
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
