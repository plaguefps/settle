#!/usr/bin/env bun
/**
 * Deploys after check-deploy-env + build. Forwards public auth vars to Wrangler.
 * Secrets must already be set via `wrangler secret put` (enforced by secrets.required).
 */

const betterAuthURL = process.env.BETTER_AUTH_URL?.replace(/\/$/, "")
if (!betterAuthURL) {
	console.error("BETTER_AUTH_URL is required")
	process.exit(1)
}

const args = ["deploy", "--var", `BETTER_AUTH_URL:${betterAuthURL}`]
const allowedHosts = process.env.BETTER_AUTH_ALLOWED_HOSTS?.trim()
if (allowedHosts) {
	args.push("--var", `BETTER_AUTH_ALLOWED_HOSTS:${allowedHosts}`)
}

const result = Bun.spawnSync(["bunx", "wrangler", ...args], {
	stdio: ["inherit", "inherit", "inherit"],
	env: process.env,
})
process.exit(result.exitCode ?? 1)
