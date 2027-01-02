import { spawnSync } from "node:child_process"
import { mkdtemp, readFile, writeFile, copyFile, rm, cp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { stripVTControlCharacters } from "node:util"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..")

const occurrences = (text, anchor) => text.split(anchor).length - 1

/**
 * Runs one subsystem's formal check.
 *
 * `spec.module` names the TLA+ module under `references/`. `spec.suites` lists
 * the real behavior tests, each as `{ dir, tests }` with test paths relative to
 * that workspace directory. With `--mutations`, every `spec.models` entry
 * (`{ name, before, after }`) must make TLC report an invariant violation, and
 * every `spec.sources` entry (`{ name, file, before, after, dir, tests, kills }`)
 * must make each named test in `kills` fail. Source mutations run only in a
 * disposable copy of the workspace; the working tree is never written.
 */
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

	const references = join(root, ".agents/skills", `verify-${area}-formal`, "references")

	const model = await readFile(join(references, `${spec.module}.tla`), "utf8")

	// Drifted anchors fail before any copy or install, so a stale control never runs silently.
	if (mutate) {
		for (const mutation of spec.models)
			if (occurrences(model, mutation.before) !== 1)
				throw new Error(`${area}: model mutation anchor drifted (${mutation.name}); audit coverage`)

		for (const mutation of spec.sources) {
			const source = await readFile(join(root, mutation.file), "utf8")

			if (occurrences(source, mutation.before) !== 1)
				throw new Error(`${area}: source mutation anchor drifted (${mutation.name}); audit coverage`)
		}
	}

	const scratch = await mkdtemp(join(tmpdir(), "settle-formal-"))

	try {
		// Mutations never write into the working repository, even when killed.
		const workspace = mutate ? join(scratch, "workspace") : root

		if (mutate) {
			await cp(root, workspace, {
				recursive: true,
				filter: path =>
					![".git", "node_modules", "dist", ".vite", ".alchemy", ".wrangler"].includes(
						basename(path),
					),
			})
			requirePass(run("vp", ["install", "--frozen-lockfile"], workspace))
		}

		const modelPath = join(scratch, `${spec.module}.tla`)
		const configPath = join(scratch, `${spec.module}.cfg`)
		await writeFile(modelPath, model)
		await copyFile(join(references, `${spec.module}.cfg`), configPath)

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

		const test = ({ dir, tests }) => run("vp", ["test", "run", ...tests], join(workspace, dir))

		const summary = output =>
			stripVTControlCharacters(output)
				.split("\n")
				.filter(line => /Test Files|Tests\s/.test(line))
				.join("\n")

		const passModel = () => {
			const output = requirePass(check())

			if (!output.includes("No error has been found")) throw new Error(output)

			return output
		}

		const output = passModel()
		console.log(`${area}: ${output.match(/\d+ states generated, [^\n]+/)?.[0] ?? "model passed"}`)

		for (const suite of spec.suites) console.log(`${suite.dir}\n${summary(requirePass(test(suite)))}`)

		if (mutate) {
			for (const mutation of spec.models) {
				await writeFile(modelPath, model.replace(mutation.before, mutation.after))
				const broken = check()
				await writeFile(modelPath, model)

				if (broken.status === 0 || !/Invariant .* is violated/.test(broken.output))
					throw new Error(
						`${area}: model mutation "${mutation.name}" did not violate an invariant\n${broken.output}`,
					)
				console.log(`${area}: model mutation "${mutation.name}" violates an invariant`)
			}

			for (const [index, mutation] of spec.sources.entries()) {
				const path = join(workspace, mutation.file)
				const original = await readFile(path, "utf8")
				// Restore the sandbox between controls; the working source is never modified.
				await writeFile(path, original.replace(mutation.before, mutation.after))
				const broken = test(mutation)
				await writeFile(path, original)
				const plain = stripVTControlCharacters(broken.output)
				await writeFile(join(scratch, `${area}-source-${index + 1}.log`), plain)

				const failed = plain
					.split("\n")
					.filter(line => /^\s*FAIL\s/.test(line) && line.includes(" > "))

				const missed = mutation.kills.filter(name => !failed.some(line => line.includes(name)))

				if (
					broken.status === 0 ||
					/Parse failure|Failed to load|SyntaxError/.test(plain) ||
					missed.length > 0
				)
					throw new Error(
						`${area}: source mutation "${mutation.name}" was not caught by ${missed.join("; ") || "a behavior check"}\n${plain}`,
					)
				console.log(`${area}: source mutation "${mutation.name}" fails ${mutation.kills.join("; ")}`)
			}

			passModel()

			for (const suite of spec.suites) requirePass(test(suite))
			console.log(`${area}: model and source mutations caught; restored baseline passed`)
		}
	} finally {
		if (process.env.FORMAL_KEEP_SCRATCH) console.log(`Evidence: ${scratch}`)
		else await rm(scratch, { recursive: true, force: true })
	}
}
