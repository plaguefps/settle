/* oxlint-disable effecttsgo/node-builtin-import, effecttsgo/prefer-effect-array,
   anti-slop-effect/no-nullish-absence --
   Tests the plain Node CI planner directly. */
import assert from "node:assert/strict"
import { test } from "node:test"
import { allUnitPackages, planCi } from "./plan.mjs"

test("push to main runs the full sweep across all three browsers", () => {
	const plan = planCi("push", [], ["README.md"])

	assert.equal(plan.sweep, "full")
	assert.equal(plan.build, true)
	assert.equal(plan.ciTests, true)
	assert.equal(plan.lintTests, true)
	assert.equal(plan.devtoolsTests, true)
	assert.deepEqual(plan.unitPackages, allUnitPackages)
	assert.equal(plan.integ, true)
	assert.equal(plan.e2e, true)
	assert.deepEqual(plan.browsers, ["chromium", "firefox", "webkit"])
})

test("ci:full label or workflow_dispatch runs the full sweep", () => {
	assert.equal(planCi("pull_request", ["ci:full"], ["docs/roadmap.md"]).sweep, "full")
	assert.equal(planCi("workflow_dispatch", [], []).sweep, "full")
})

test("docs and agent instructions skip tests, build, and browsers", () => {
	const plan = planCi(
		"pull_request",
		[],
		[
			"AGENTS.md",
			"CONTRIBUTING.md",
			"docs/bots.md",
			".agents/skills/verify-settle/SKILL.md",
			".github/workflows/deploy.yml",
		],
	)

	assert.equal(plan.sweep, "pr")
	assert.equal(plan.build, false)
	assert.equal(plan.ciTests, false)
	assert.equal(plan.lintTests, false)
	assert.equal(plan.devtoolsTests, false)
	assert.deepEqual(plan.unitPackages, [])
	assert.equal(plan.integ, false)
	assert.equal(plan.e2e, false)
	assert.deepEqual(plan.browsers, [])
})

test("apps/web changes skip server, integ, and workspace packages and run chromium setup smoke", () => {
	const plan = planCi(
		"pull_request",
		[],
		["apps/web/src/components/trade/deal.ts", "apps/web/src/style.css"],
	)

	assert.equal(plan.sweep, "pr")
	assert.equal(plan.build, true)
	assert.deepEqual(plan.unitPackages, ["@settle/web"])
	assert.equal(plan.integ, false)
	assert.equal(plan.e2e, true)
	assert.deepEqual(plan.browsers, ["chromium setup"])
})

test("apps/server changes skip web unit tests and workspace packages", () => {
	const plan = planCi("pull_request", [], ["apps/server/src/durable-objects/game-room/clock.ts"])

	assert.equal(plan.build, false)
	assert.deepEqual(plan.unitPackages, ["@settle/server"])
	assert.equal(plan.integ, true)
	assert.equal(plan.e2e, true)
	assert.deepEqual(plan.browsers, ["chromium setup"])
})

test("packages/bots changes test bots, server, integ, and e2e without browsers", () => {
	const plan = planCi("pull_request", [], ["packages/bots/src/decide.ts"])

	assert.equal(plan.build, false)
	assert.deepEqual(plan.unitPackages, ["@settle/bots", "@settle/server"])
	assert.equal(plan.integ, true)
	assert.equal(plan.e2e, true)
	assert.deepEqual(plan.browsers, [])
})

test("packages/protocol changes test protocol, web, server, integ, e2e, and smoke browser", () => {
	const plan = planCi("pull_request", [], ["packages/protocol/src/messages.ts"])

	assert.equal(plan.build, true)
	assert.deepEqual(plan.unitPackages, ["@settle/protocol", "@settle/web", "@settle/server"])
	assert.equal(plan.integ, true)
	assert.equal(plan.e2e, true)
	assert.deepEqual(plan.browsers, ["chromium setup"])
})

test("browser harness changes run full chromium sweep (setup + parity)", () => {
	const plan = planCi("pull_request", [], ["apps/web/test/verify-rooms.mjs"])

	assert.equal(plan.build, false)
	assert.deepEqual(plan.unitPackages, [])
	assert.equal(plan.integ, false)
	assert.equal(plan.e2e, false)
	assert.deepEqual(plan.browsers, ["chromium"])
})

test("tests/e2e changes run only e2e", () => {
	const plan = planCi("pull_request", [], ["tests/e2e/trading.play.test.ts"])

	assert.equal(plan.build, false)
	assert.deepEqual(plan.unitPackages, [])
	assert.equal(plan.integ, false)
	assert.equal(plan.e2e, true)
	assert.deepEqual(plan.browsers, [])
})

test("tools/oxlint and tools/devtools only run their respective suites", () => {
	const lintPlan = planCi("pull_request", [], ["tools/oxlint/anti-slop/effect/index.ts"])
	assert.equal(lintPlan.lintTests, true)
	assert.equal(lintPlan.devtoolsTests, false)
	assert.deepEqual(lintPlan.unitPackages, [])

	const devToolsPlan = planCi("pull_request", [], ["tools/devtools/mcp.mjs"])
	assert.equal(devToolsPlan.devtoolsTests, true)
	assert.equal(devToolsPlan.lintTests, false)
	assert.deepEqual(devToolsPlan.unitPackages, [])
})

test("unknown files or missing diff fall back safely", () => {
	const unknown = planCi("pull_request", [], ["some-new-root-config.toml"])
	assert.equal(unknown.sweep, "pr")
	assert.deepEqual(unknown.unitPackages, allUnitPackages)
	assert.equal(unknown.integ, true)
	assert.equal(unknown.e2e, true)
	assert.deepEqual(unknown.browsers, ["chromium setup"])

	const noDiff = planCi("pull_request", [], null)
	assert.equal(noDiff.sweep, "full")
	assert.deepEqual(noDiff.browsers, ["chromium", "firefox", "webkit"])
})
