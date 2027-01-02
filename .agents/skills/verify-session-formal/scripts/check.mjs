import { verify } from "./lib/check.mjs"

const room = "apps/server/src/durable-objects/game-room/room-state.ts"
const roomEvent = "src/durable-objects/game-room/room-event.test.ts"
const handoff = "stores the final placement as a started game with its deck shuffled, one version later"

await verify("session", {
	module: "Session",
	suites: [
		{
			dir: "packages/game-engine",
			tests: ["src/setup.test.ts", "src/turn.test.ts", "src/build.test.ts", "src/awards.test.ts"],
		},
		{ dir: "apps/server", tests: [roomEvent] },
	],
	models: [
		{
			name: "build before rolling",
			before: 'Build == /\\ ~busy /\\ phase = "playing" /\\ rolled',
			after: 'Build == /\\ ~busy /\\ phase = "playing" /\\ ~rolled',
		},
		{
			name: "save with a draw pending",
			before: 'Save == /\\ busy /\\ draw = "none"',
			after: "Save == /\\ busy",
		},
		{
			name: "final placement keeps placing",
			before: 'THEN phase\' = "playing" /\\ draw\' = "deck"',
			after: 'THEN phase\' = "placing" /\\ draw\' = "none"',
		},
	],
	sources: [
		{
			name: "ordinary actions require before-roll timing",
			file: "packages/game-engine/src/game.ts",
			before: '(attempt.kind === "roll" ? "before-roll" : "after-roll")',
			after: '"before-roll"',
			dir: "packages/game-engine",
			tests: ["src/awards.test.ts"],
			kills: [
				"acquires at five atomically and rejects a stale holder",
				"retains an incumbent tie and transfers to a unique higher road",
			],
		},
		{
			name: "room never starts the game after the final placement",
			file: room,
			before: 'if (projectSetup(placed.setup).progress.kind !== "complete")',
			after: "if (true)",
			dir: "apps/server",
			tests: [roomEvent],
			kills: [`${handoff} (3 seats)`, `${handoff} (4 seats)`],
		},
		{
			name: "room saves without settling draws",
			file: room,
			before: 'if (room.kind !== "playing") return room',
			after: "return room",
			dir: "apps/server",
			tests: [roomEvent],
			kills: [
				`${handoff} (3 seats)`,
				"resolves a roll inside the same event, so no stored record waits on dice",
			],
		},
	],
})
