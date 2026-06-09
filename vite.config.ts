import { cloudflare } from "@cloudflare/vite-plugin"
import babel from "@rolldown/plugin-babel"
import tailwindcss from "@tailwindcss/vite"
import { devtools } from "@tanstack/devtools-vite"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import viteReact, { reactCompilerPreset } from "@vitejs/plugin-react"
import agents from "agents/vite"
import { defineConfig } from "vite"

export default defineConfig({
	resolve: { tsconfigPaths: true },
	preview: {
		allowedHosts: [".trycloudflare.com"],
	},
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
})
