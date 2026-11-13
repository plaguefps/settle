import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

if (process.argv.slice(2).some(arg => arg !== "--mutations"))
	throw new Error(
		"Usage: node .agents/skills/verify-session-formal/scripts/check-all.mjs [--mutations]",
	)

for (const area of ["requests", "seven", "trade", "development", "session"]) {
	const script = fileURLToPath(
		new URL(`../../verify-${area}-formal/scripts/check.mjs`, import.meta.url),
	)
	const result = spawnSync(process.execPath, [script, ...process.argv.slice(2)], {
		stdio: "inherit",
	})
	if (result.error) throw result.error
	if (result.status !== 0) process.exit(result.status ?? 1)
}
