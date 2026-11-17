import { verify } from "../../verify-session-formal/scripts/lib/check.mjs"

await verify("seven", {
	module: "Seven",
	suites: [{ dir: "packages/game-engine", tests: ["src/seven.test.ts"] }],
	models: [
		{
			name: "discard adds cards",
			before: "![Head(queue)] = @ - 4",
			after: "![Head(queue)] = @ + 4",
		},
	],
	sources: [
		{
			name: "discard adds cards",
			file: "packages/game-engine/src/game.ts",
			before: "nextHand[resource] -= decoded.success[resource]",
			after: "nextHand[resource] += decoded.success[resource]",
			dir: "packages/game-engine",
			tests: ["src/seven.test.ts"],
			kills: [
				"3 seats discard once in roster order with roller C",
				"4 seats discard once in roster order with roller C",
			],
		},
	],
})
