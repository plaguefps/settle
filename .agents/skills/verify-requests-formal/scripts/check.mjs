import { verify } from "../../verify-session-formal/scripts/lib/check.mjs"

await verify("requests", {
	module: "Requests",
	tests: ["turn.test.ts", "development.test.ts"],
	before: "expected.generation !== game.generation || expected.revision !== game.revision",
	after: "false",
	modelBefore: "/\\ g = requestGen /\\ r = requestRev",
	modelAfter: "/\\ TRUE",
})
