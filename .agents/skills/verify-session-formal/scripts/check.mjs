import { verify } from "./lib/check.mjs"

await verify("session", {
	module: "Session",
	tests: ["setup.test.ts", "turn.test.ts", "build.test.ts", "awards.test.ts"],
	before: '(attempt.kind === "roll" ? "before-roll" : "after-roll")',
	after: '"before-roll"',
	modelBefore: 'Build == /\\ phase = "after-roll"',
	modelAfter: 'Build == /\\ phase = "before-roll"',
})
