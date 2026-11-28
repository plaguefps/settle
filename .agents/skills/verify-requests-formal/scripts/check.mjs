import { verify } from "../../verify-session-formal/scripts/lib/check.mjs"

const room = "apps/server/src/durable-objects/game-room/room-state.ts"
const roomState = "src/durable-objects/game-room/room-state.test.ts"

await verify("requests", {
	module: "Requests",
	suites: [
		{ dir: "packages/game-engine", tests: ["src/turn.test.ts"] },
		{ dir: "apps/server", tests: [roomState] },
		{ dir: "apps/web", tests: ["src/connections/room.test.ts", "src/app/online.story.test.ts"] },
	],
	models: [
		{
			name: "room accepts a stale token",
			before: " /\\ c.token = version\n",
			after: "\n",
		},
		{
			name: "room trusts the seat a frame names",
			before: 'IF c.seat = "own" /\\ ',
			after: "IF ",
		},
		{
			name: "client adopts an equal view",
			before: "adopt == f.v > held IN",
			after: "adopt == f.v >= held IN",
		},
	],
	sources: [
		{
			name: "engine accepts a stale token",
			file: "packages/game-engine/src/game.ts",
			before:
				"TurnRejection> {\n\tif (expected.generation !== game.generation || expected.revision !== game.revision)",
			after: "TurnRejection> {\n\tif (false)",
			dir: "packages/game-engine",
			tests: ["src/turn.test.ts"],
			kills: ["rejects stale, wrong-seat, wrong-phase and restarted delivery without replacement state"],
		},
		{
			name: "room trusts the seat a turn attempt names",
			file: room,
			before: 'if (attempt.expected.seat !== seat) return Result.fail({ kind: "wrong-seat" })',
			after: "",
			dir: "apps/server",
			tests: [roomState],
			kills: ["rejects every offered attempt submitted from another seat, before the engine sees it"],
		},
		{
			name: "room projects the host's view for every seat",
			file: room,
			before: "view: projectFor({ game: room.game, viewer }),",
			after: "view: projectFor({ game: room.game, viewer: host }),",
			dir: "apps/server",
			tests: [roomState],
			kills: [
				"sends each seat exactly its own true hand and held cards, and no other seat's",
				"projects each seat's view for that seat alone",
			],
		},
		{
			name: "client adopts an equal view",
			file: "apps/web/src/connections/room.ts",
			before: "Order.isGreaterThan(keyOrder)",
			after: "Order.isGreaterThanOrEqualTo(keyOrder)",
			dir: "apps/web",
			tests: ["src/connections/room.test.ts", "src/app/online.story.test.ts"],
			kills: [
				"takes only a strictly newer view",
				"keeps a shown rejection when a reconnect re-sends the view it already holds",
			],
		},
	],
})
