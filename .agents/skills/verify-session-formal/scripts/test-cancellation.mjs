import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { watch } from "node:fs"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve, dirname } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..")
const files = [
	"packages/game-engine/src/game.ts",
	"apps/server/src/durable-objects/game-room/room-state.ts",
	"apps/web/src/connections/room.ts",
]
const originals = await Promise.all(files.map(file => readFile(join(root, file))))

for (const signal of ["SIGINT", "SIGTERM"]) {
	await test(`${signal} during a real mutation leaves working source unchanged`, async () => {
		const scratch = await mkdtemp(join(tmpdir(), "settle-cancel-test-"))
		let child
		let closed
		let output = ""
		let timer
		const changed = new Promise((accept, reject) => {
			const observer = watch(scratch, { recursive: true }, (_event, filename) => {
				if (!filename?.endsWith("workspace/packages/game-engine/src/game.ts")) return
				readFile(join(scratch, filename), "utf8").then(
					source => {
						if (source.includes("nextHand[resource] += decoded.success[resource]")) {
							observer.close()
							accept()
						}
					},
					() => {},
				)
			})
			child = spawn(
				process.execPath,
				[join(root, ".agents/skills/verify-seven-formal/scripts/check.mjs"), "--mutations"],
				{
					cwd: root,
					detached: true,
					env: { ...process.env, TMPDIR: scratch },
					stdio: ["ignore", "pipe", "pipe"],
				},
			)
			child.stdout.on("data", data => {
				output += data
			})
			child.stderr.on("data", data => {
				output += data
			})
			closed = new Promise(done =>
				child.once("close", (code, received) => {
					observer.close()
					reject(new Error(`Checker exited before cancellation: ${code}/${received}\n${output}`))
					done({ code, signal: received })
				}),
			)
			child.once("error", reject)
			timer = setTimeout(() => {
				observer.close()
				reject(new Error(`Mutation not observed\n${output}`))
			}, 60000)
		})
		try {
			await changed
			process.kill(-child.pid, signal)
			const result = await closed
			assert.equal(result.signal, signal)
			for (const [index, file] of files.entries()) {
				assert.deepEqual(await readFile(join(root, file)), originals[index], file)
			}
		} finally {
			clearTimeout(timer)
			if (child?.exitCode === null && child?.signalCode === null) {
				process.kill(-child.pid, "SIGKILL")
				await closed
			}
			await rm(scratch, { recursive: true, force: true })
		}
	})
}
