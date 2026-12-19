import { defineConfig } from "vite-plus"

export default defineConfig({
	test: {
		// Some plays run a whole game of bots that trade, which takes CI about five seconds.
		testTimeout: 30_000,
	},
})
