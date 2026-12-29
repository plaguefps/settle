import { verify } from "../../verify-session-formal/scripts/lib/check.mjs"

const everyOrder = [
	"3 seats discard at once in every order with roller C",
	"4 seats discard at once in every order with roller C",
]

await verify("seven", {
	module: "Seven",
	suites: [{ dir: "packages/game-engine", tests: ["src/seven.test.ts"] }],
	models: [
		{
			name: "discard adds cards",
			before: "![s] = @ - 4]",
			after: "![s] = @ + 4]",
		},
		{
			name: "robber moves before the last discard",
			before: `phase' \\in IF owing' = {} THEN {"moving-robber","ready"} ELSE {phase}`,
			after: `phase' = "moving-robber"`,
		},
		{
			name: "a seat discards twice",
			before: "owing' = owing \\ {s}",
			after: "owing' = owing",
		},
	],
	sources: [
		{
			name: "discard adds cards",
			file: "packages/game-engine/src/game.ts",
			before: "nextHand[resource] -= cards[resource]",
			after: "nextHand[resource] += cards[resource]",
			dir: "packages/game-engine",
			tests: ["src/seven.test.ts"],
			kills: everyOrder,
		},
		{
			name: "discard token is the current revision",
			file: "packages/game-engine/src/game.ts",
			before: "expected.revision !== window.opened",
			after: "expected.revision !== game.revision",
			dir: "packages/game-engine",
			tests: ["src/seven.test.ts"],
			kills: [...everyOrder, "rejects stale, duplicate, non-owing, wrong-count and closed-window discards"],
		},
		{
			name: "robber moves before the last discard",
			file: "packages/game-engine/src/game.ts",
			before: "const activity: Activity = Array.isReadonlyArrayNonEmpty(owing)",
			after: "const activity: Activity = Array.isReadonlyArrayNonEmpty([])",
			dir: "packages/game-engine",
			tests: ["src/seven.test.ts"],
			kills: everyOrder,
		},
		{
			name: "a seat discards twice",
			file: "packages/game-engine/src/game.ts",
			before: 'if (!window.owing.includes(expected.seat)) return reject("wrong-seat")',
			after: "",
			dir: "packages/game-engine",
			tests: ["src/seven.test.ts"],
			kills: [...everyOrder, "rejects stale, duplicate, non-owing, wrong-count and closed-window discards"],
		},
	],
})
