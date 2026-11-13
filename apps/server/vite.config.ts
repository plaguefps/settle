import { defineConfig } from "vite-plus"

export default defineConfig({
	// The Alchemy harness and @effect/vitest import `vitest`; route them to the runner Vite+ hosts.
	resolve: { alias: [{ find: /^vitest$/, replacement: "vite-plus/test" }] },
	test: {
		// The integration suite boots the local stack on its own port, beside any `vpr dev:online`.
		env: { SETTLE_DEV_PORT: "5299", SETTLE_WEB_ROOT: "../web" },
		server: { deps: { inline: [/@alchemy\.run\/test/, /@effect\/vitest/] } },
		testTimeout: 180_000,
		hookTimeout: 240_000,
	},
})
