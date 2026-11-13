import { spawnSync } from "node:child_process"
import { mkdtemp, readFile, writeFile, copyFile, rm, cp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { stripVTControlCharacters } from "node:util"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..")

export async function verify(area, spec) {
	const run = (cmd, args, cwd = root) => {
		const result = spawnSync(cmd, args, { cwd, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 })

		if (result.error) throw result.error

		return { status: result.status, output: result.stdout + result.stderr }
	}

	const requirePass = result => {
		if (result.status !== 0) throw new Error(result.output)

		return result.output
	}

	const mise = args => requirePass(run("mise", args)).trim()

	// TLC 1.7.4 is checksum-pinned; the Java major is reproducible via mise.
	const tlcTool =
		"http:tla2tools[url=https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar,checksum=sha256:936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88]@1.7.4"

	let java = process.env.JAVA

	let jar = process.env.TLA2TOOLS

	if (!java || !jar) {
		mise(["install", "java@temurin-25", tlcTool])
		java ??= mise(["which", "java", "--tool", "java@temurin-25"])
		jar ??= join(mise(["where", tlcTool]), "tla2tools.jar")
	}

	const mutate = process.argv.includes("--mutations")

	const scratch = await mkdtemp(join(tmpdir(), "settle-formal-"))

	try {
		// Mutations never write into the working repository, even when killed.
		const workspace = mutate ? join(scratch, "workspace") : root

		if (mutate) {
			await cp(root, workspace, {
				recursive: true,
				filter: path => ![".git", "node_modules", "dist", ".vite"].includes(basename(path)),
			})
			requirePass(run("vp", ["install", "--frozen-lockfile"], workspace))
		}

		const sourcePath = join(workspace, "packages/game-engine/src/game.ts")

		const original = await readFile(sourcePath, "utf8")

		const appPath = join(workspace, "apps/web/src/main.ts")

		const appOriginal = await readFile(appPath, "utf8")

		const modelPath = join(scratch, `${spec.module}.tla`)
		const configPath = join(scratch, `${spec.module}.cfg`)
		const model = await readFile(
			join(root, ".agents/skills", `verify-${area}-formal`, "references", `${spec.module}.tla`),
			"utf8",
		)
		await writeFile(modelPath, model)
		await copyFile(
			join(root, ".agents/skills", `verify-${area}-formal`, "references", `${spec.module}.cfg`),
			configPath,
		)

		const check = () =>
			run(
				java,
				[
					"-XX:+UseParallelGC",
					"-cp",
					jar,
					"tlc2.TLC",
					"-workers",
					"1",
					"-fp",
					"0",
					"-config",
					configPath,
					modelPath,
				],
				scratch,
			)

		const test = () =>
			run(
				"vp",
				["test", "run", ...spec.tests.map(file => `src/${file}`)],
				join(workspace, "packages/game-engine"),
			)

		const appTest = () =>
			run("vp", ["test", "run", "src/main.story.test.ts"], join(workspace, "apps/web"))

		if (area === "session" || area === "requests") requirePass(appTest())
		const output = requirePass(check())

		if (!output.includes("No error has been found")) throw new Error(output)
		console.log(`${area}: ${output.match(/\d+ states generated, [^\n]+/)?.[0] ?? "model passed"}`)
		const testOutput = requirePass(test())
		console.log(
			stripVTControlCharacters(testOutput)
				.split("\n")
				.filter(line => /Test Files|Tests\s/.test(line))
				.join("\n"),
		)

		if (mutate) {
			if (!model.includes(spec.modelBefore) || !original.includes(spec.before))
				throw new Error(`${area}: mutation anchor drifted; audit coverage`)
			await writeFile(modelPath, model.replace(spec.modelBefore, spec.modelAfter))
			const brokenModel = check()

			if (brokenModel.status === 0 || !/Invariant .* is violated/.test(brokenModel.output))
				throw new Error(
					`${area}: model mutation did not violate an invariant\n${brokenModel.output}`,
				)
			await writeFile(modelPath, model)
			// Restore the sandbox between controls; the working source is never modified.
			await writeFile(sourcePath, original.replace(spec.before, spec.after))
			const brokenCode = test()
			await writeFile(sourcePath, original)

			if (
				brokenCode.status === 0 ||
				!/AssertionError|FAIL/.test(brokenCode.output) ||
				/Parse failure|Failed to load|SyntaxError/.test(brokenCode.output)
			)
				throw new Error(
					`${area}: source mutation was not caught by a behavior check\n${brokenCode.output}`,
				)
			await writeFile(join(scratch, `${area}-mutation.log`), brokenCode.output)

			if (area === "session" || area === "requests") {
				const before =
					area === "session"
						? 'projectSetup(result.setup).progress.kind === "complete"'
						: "requestsEqual(model.pendingBoard.value, request)"

				if (!appOriginal.includes(before)) throw new Error("App mutation anchor drifted")
				await writeFile(appPath, appOriginal.replace(before, area === "session" ? "false" : "true"))
				const brokenApp = appTest()
				await writeFile(appPath, appOriginal)

				if (
					brokenApp.status === 0 ||
					!/AssertionError|FAIL/.test(brokenApp.output) ||
					/Parse failure|Failed to load|SyntaxError/.test(brokenApp.output)
				)
					throw new Error(`App mutation missed: ${brokenApp.output}`)
				await writeFile(join(scratch, `${area}-app-mutation.log`), brokenApp.output)
				requirePass(appTest())
			}

			requirePass(check())
			requirePass(test())
			console.log(`${area}: model and source mutations caught; restored baseline passed`)
		}
	} finally {
		if (process.env.FORMAL_KEEP_SCRATCH) console.log(`Evidence: ${scratch}`)
		else await rm(scratch, { recursive: true, force: true })
	}
}
