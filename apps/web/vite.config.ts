import { foldkit } from "@foldkit/vite-plugin"
import { defineConfig } from "vite-plus"

export default defineConfig({
	plugins: [foldkit()],
	publicDir: "../../public",
	server: { host: "0.0.0.0", port: 5173 },
	preview: { host: "0.0.0.0", port: 5173 },
})
