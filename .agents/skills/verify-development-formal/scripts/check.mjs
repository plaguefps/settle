import { verify } from "../../verify-session-formal/scripts/lib/check.mjs"

await verify("development", {
	module: "Development",
	suites: [{ dir: "packages/game-engine", tests: ["src/development.test.ts"] }],
	models: [
		{
			name: "ignore the allowance and ready inventory",
			before: '/\\ ~used /\\ source = "ready"',
			after: "/\\ TRUE",
		},
	],
	sources: [
		{
			name: "action-card rejection OR becomes AND",
			file: "packages/game-engine/src/game.ts",
			before: "turn.actionCardUsed || !own.development.ready.includes(kind)",
			after: "turn.actionCardUsed && !own.development.ready.includes(kind)",
			dir: "packages/game-engine",
			tests: ["src/development.test.ts"],
			kills: [
				"keeps old and newly bought same-kind cards separate and carries allowance through a roll",
				"buys the top card atomically, charges exact cost and promotes only at outgoing turn end",
			],
		},
	],
})
