import { verify } from "../../verify-session-formal/scripts/lib/check.mjs"

await verify("trade", {
	module: "Trade",
	suites: [{ dir: "packages/game-engine", tests: ["src/negotiation.test.ts"] }],
	models: [
		{ name: "credit the proposer", before: "![from] = @ - 1", after: "![from] = @ + 1" },
	],
	sources: [
		{
			name: "credit the proposer",
			file: "packages/game-engine/src/game.ts",
			before: "(seat.id === offer.from ? -1 : 1)",
			after: "(seat.id === offer.from ? 1 : 1)",
			dir: "packages/game-engine",
			tests: ["src/negotiation.test.ts"],
			kills: [
				"supports both active orientations for three and four seats with atomic multi-resource payments",
			],
		},
	],
})
