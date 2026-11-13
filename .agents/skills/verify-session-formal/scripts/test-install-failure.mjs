import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtemp, mkdir, writeFile, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, resolve, delimiter } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..")

await test("failed dependency install removes its temporary workspace", async () => {
	const scratch = await mkdtemp(join(tmpdir(), "settle-install-failure-"))
	try {
		const bin = join(scratch, "bin")
		await mkdir(bin)
		await writeFile(join(bin, "vp"), "#!/bin/sh\necho injected-install-failure >&2\nexit 42\n", {
			mode: 0o755,
		})
		const env = {
			...process.env,
			TMPDIR: scratch,
			PATH: `${bin}${delimiter}${process.env.PATH}`,
			JAVA: process.execPath,
			TLA2TOOLS: join(scratch, "unused.jar"),
		}
		delete env.FORMAL_KEEP_SCRATCH
		const result = spawnSync(
			process.execPath,
			[join(root, ".agents/skills/verify-seven-formal/scripts/check.mjs"), "--mutations"],
			{ cwd: root, env, encoding: "utf8" },
		)
		assert.equal(result.status, 1)
		assert.match(result.stderr, /injected-install-failure/)
		assert.deepEqual(await readdir(scratch), ["bin"])
	} finally {
		await rm(scratch, { recursive: true, force: true })
	}
})
