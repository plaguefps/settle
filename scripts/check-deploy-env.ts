#!/usr/bin/env bun
/**
 * Validates deploy-time env before `vite build` / `wrangler deploy`.
 * Non-secret vars must be present in the shell; secrets are validated by wrangler.
 */

const PLACEHOLDER_D1_ID = "00000000-0000-0000-0000-000000000000"

function fail(message: string): never {
	console.error(`deploy check failed: ${message}`)
	process.exit(1)
}

const betterAuthURL = process.env.BETTER_AUTH_URL?.replace(/\/$/, "")
if (!betterAuthURL) {
	fail("Set BETTER_AUTH_URL to your public HTTPS origin (e.g. https://settle.example.com).")
}
if (!betterAuthURL.startsWith("https://") && process.env.ALLOW_INSECURE_AUTH_URL !== "1") {
	fail(
		"BETTER_AUTH_URL must be https:// for production (set ALLOW_INSECURE_AUTH_URL=1 to override).",
	)
}

const wranglerPath = new URL("../wrangler.jsonc", import.meta.url)
const wranglerText = await Bun.file(wranglerPath).text()
if (wranglerText.includes(PLACEHOLDER_D1_ID)) {
	fail(
		"Replace d1_databases[0].database_id in wrangler.jsonc with the UUID from `bunx wrangler d1 create settle-main`.",
	)
}

console.log(`deploy check ok (BETTER_AUTH_URL=${betterAuthURL})`)
