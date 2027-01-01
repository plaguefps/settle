/* oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console, effecttsgo/global-json,
   effecttsgo/prefer-effect-array, effecttsgo/prefer-effect-string, effecttsgo/process-env,
   effecttsgo/missing-pipeable-signature, effecttsgo/strict-boolean-expressions,
   anti-slop-effect/no-nullish-absence --
   Plain Node CI helper that runs before workspace packages are built or loaded. */
import { execFileSync } from "node:child_process"
import { appendFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

export const allUnitPackages = [
	"@settle/game-model",
	"@settle/game-engine",
	"@settle/protocol",
	"@settle/bots",
	"@settle/web",
	"@settle/server",
]

const fullBrowsers = ["chromium", "firefox", "webkit"]

const browserHarnessFiles = new Set([
	"apps/web/test/browser-sweep.mjs",
	"apps/web/test/verify-rooms.mjs",
	"apps/web/test/harness/https-front.mjs",
])

const globalConfigFiles = new Set([
	"package.json",
	"pnpm-lock.yaml",
	"pnpm-workspace.yaml",
	"tsconfig.json",
	"vite.config.ts",
	".github/workflows/ci.yml",
])

const docOnlyFiles = new Set([
	"AGENTS.md",
	"CONTRIBUTING.md",
	"README.md",
	"LICENSE",
	".gitignore",
	".mcp.json",
	".github/workflows/deploy.yml",
])

const isDocOnly = file =>
	docOnlyFiles.has(file) ||
	file.startsWith("docs/") ||
	file.startsWith(".agents/") ||
	file.endsWith(".md")

const createFullPlan = (sweep, reason, browsers) => ({
	sweep,
	reason,
	build: true,
	ciTests: true,
	lintTests: true,
	devtoolsTests: true,
	unitPackages: [...allUnitPackages],
	integ: true,
	e2e: true,
	browsers,
})

/**
 * Computes which CI suites must run for an event, PR labels, and changed paths.
 * Returns a full sweep for pushes to main, manual dispatches, `ci:full` PRs,
 * or whenever a file diff is unavailable.
 */
export const planCi = (event, labels, files) => {
	if (event === "push")
		return createFullPlan("full", "Full sweep on merge to main", [...fullBrowsers])

	if (event === "workflow_dispatch")
		return createFullPlan("full", "Full sweep via manual dispatch", [...fullBrowsers])

	if (labels.includes("ci:full"))
		return createFullPlan("full", "Full sweep requested by ci:full label", [...fullBrowsers])

	if (files === null)
		return createFullPlan("full", "Full sweep fallback (changed files unavailable)", [
			...fullBrowsers,
		])

	const packages = new Set()
	let build = false
	let ciTests = false
	let lintTests = false
	let devtoolsTests = false
	let integ = false
	let e2e = false
	/** @type {"none" | "smoke" | "chromium"} */
	let browserMode = "none"

	const addPackages = list => {
		for (const pkg of list) packages.add(pkg)
	}

	const requireBrowser = mode => {
		if (mode === "chromium" || browserMode === "none") browserMode = mode
	}

	const requireAllPr = () => {
		build = true
		ciTests = true
		lintTests = true
		devtoolsTests = true
		addPackages(allUnitPackages)
		integ = true
		e2e = true
		requireBrowser("smoke")
	}

	for (const file of files) {
		if (isDocOnly(file)) continue

		if (
			globalConfigFiles.has(file) ||
			file.startsWith("packages/tsconfig/") ||
			file.startsWith("tools/ci/")
		) {
			requireAllPr()
			continue
		}

		if (file.startsWith("tools/oxlint/")) {
			lintTests = true
			continue
		}

		if (file === "tools/devtools/servers.mjs") {
			devtoolsTests = true
			build = true
			packages.add("@settle/web")
			requireBrowser("smoke")
			continue
		}

		if (file.startsWith("tools/devtools/")) {
			devtoolsTests = true
			continue
		}

		if (file.startsWith("packages/game-model/")) {
			addPackages(allUnitPackages)
			build = true
			integ = true
			e2e = true
			requireBrowser("smoke")
			continue
		}

		if (file.startsWith("packages/game-engine/")) {
			addPackages([
				"@settle/game-engine",
				"@settle/protocol",
				"@settle/bots",
				"@settle/web",
				"@settle/server",
			])
			build = true
			integ = true
			e2e = true
			requireBrowser("smoke")
			continue
		}

		if (file.startsWith("packages/protocol/")) {
			addPackages(["@settle/protocol", "@settle/web", "@settle/server"])
			build = true
			integ = true
			e2e = true
			requireBrowser("smoke")
			continue
		}

		if (file.startsWith("packages/bots/")) {
			addPackages(["@settle/bots", "@settle/server"])
			integ = true
			e2e = true
			continue
		}

		if (file.startsWith("apps/server/")) {
			packages.add("@settle/server")
			integ = true
			e2e = true
			requireBrowser("smoke")
			continue
		}

		if (browserHarnessFiles.has(file)) {
			requireBrowser("chromium")
			continue
		}

		if (file.startsWith("apps/web/")) {
			packages.add("@settle/web")
			build = true
			e2e = true
			requireBrowser("smoke")
			continue
		}

		if (file.startsWith("public/")) {
			build = true
			requireBrowser("smoke")
			continue
		}

		if (file.startsWith("infra/")) {
			build = true
			integ = true
			requireBrowser("smoke")
			continue
		}

		if (file.startsWith("tests/e2e/")) {
			e2e = true
			continue
		}

		// Unknown file outside mapped areas: stay safe and run the full PR suite.
		requireAllPr()
	}

	const unitPackages = allUnitPackages.filter(pkg => packages.has(pkg))

	const browsers =
		browserMode === "chromium" ? ["chromium"] : browserMode === "smoke" ? ["chromium setup"] : []

	return {
		sweep: "pr",
		reason:
			files.length === 0
				? "No changed files detected"
				: `Targeted PR plan for ${files.length} changed file(s)`,
		build,
		ciTests,
		lintTests,
		devtoolsTests,
		unitPackages,
		integ,
		e2e,
		browsers,
	}
}

const changedFilesFromGit = (baseSha, headSha) => {
	if (!baseSha || !headSha) return null

	try {
		const output = execFileSync("git", ["diff", "--name-only", `${baseSha}...${headSha}`], {
			encoding: "utf8",
		}).trim()

		return output === "" ? [] : output.split("\n").filter(Boolean)
	} catch {
		return null
	}
}

const formatOutputs = plan => {
	const hasUnit =
		plan.ciTests || plan.lintTests || plan.devtoolsTests || plan.unitPackages.length > 0

	return [
		`sweep=${plan.sweep}`,
		`build=${plan.build}`,
		`has_unit=${hasUnit}`,
		`ci_tests=${plan.ciTests}`,
		`lint_tests=${plan.lintTests}`,
		`devtools_tests=${plan.devtoolsTests}`,
		`unit_packages=${plan.unitPackages.join(" ")}`,
		`integ=${plan.integ}`,
		`e2e=${plan.e2e}`,
		`has_browsers=${plan.browsers.length > 0}`,
		`browsers=${JSON.stringify(plan.browsers)}`,
	].join("\n")
}

const formatSummary = (plan, files) => {
	const lines = [
		`### CI Plan (\`${plan.sweep}\`)`,
		"",
		plan.reason,
		"",
		"| Suite | Selected |",
		"| --- | --- |",
		`| Check (\`vp check\`) | always |`,
		`| Build | ${plan.build ? "yes" : "skip"} |`,
		`| Unit packages | ${plan.unitPackages.length > 0 ? plan.unitPackages.map(pkg => `\`${pkg}\``).join(", ") : "skip"} |`,
		`| Tool tests | ${[plan.ciTests && "ci", plan.lintTests && "lint", plan.devtoolsTests && "devtools"].filter(Boolean).join(", ") || "skip"} |`,
		`| Server integration | ${plan.integ ? "yes" : "skip"} |`,
		`| In-process E2E | ${plan.e2e ? "yes" : "skip"} |`,
		`| Browsers | ${plan.browsers.length > 0 ? plan.browsers.map(target => `\`${target}\``).join(", ") : "skip"} |`,
	]

	if (files && files.length > 0) {
		const shown = files.slice(0, 20)
		lines.push(
			"",
			`Changed files (${files.length}): ${shown.map(file => `\`${file}\``).join(", ")}${files.length > shown.length ? ", …" : ""}`,
		)
	}

	return `${lines.join("\n")}\n`
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
	const event = process.env.GITHUB_EVENT_NAME || "pull_request"

	const labels = (process.env.CI_PR_LABELS || "")
		.split(",")
		.map(label => label.trim())
		.filter(Boolean)

	const files =
		event === "pull_request"
			? changedFilesFromGit(process.env.CI_BASE_SHA || "", process.env.CI_HEAD_SHA || "HEAD")
			: []

	const plan = planCi(event, labels, files)

	if (process.env.GITHUB_OUTPUT)
		appendFileSync(process.env.GITHUB_OUTPUT, `${formatOutputs(plan)}\n`)

	if (process.env.GITHUB_STEP_SUMMARY)
		appendFileSync(process.env.GITHUB_STEP_SUMMARY, formatSummary(plan, files))

	console.log(JSON.stringify(plan, null, 2))
}
