import { verify } from "../../verify-session-formal/scripts/lib/check.mjs"

await verify("development", {
	module: "Development",
	tests: ["development.test.ts"],
	before: "turn.actionCardUsed || !own.development.ready.includes(kind)",
	after: "turn.actionCardUsed && !own.development.ready.includes(kind)",
	modelBefore: '/\\ ~used /\\ source = "ready"',
	modelAfter: "/\\ TRUE",
})
