import {
	Activity,
	attemptPlacement,
	attemptTurn,
	createSetup,
	DrawView,
	Game,
	GameProgress,
	projectFor,
	projectPlacement,
	projectSetup,
	resolveDevelopmentDeck,
	resolveRoll,
	Setup,
	SetupProjection,
	standardDeck,
	startGame,
	TurnResult,
	type SeatId,
	type TurnAttempt,
} from "@settle/game-engine"
import { createBaseBoard } from "@settle/game-model"
import { Array, Effect, Option, Result, Schema, SchemaAST, String as Str } from "effect"
import { describe, expect, it } from "vite-plus/test"
import {
	standardColors,
	ClientFrame,
	ClientMessage,
	joinRequested,
	PlayingStage,
	standardSettings,
	RoomCode,
	RoomSettings,
	roomPaths,
	ServerFrame,
	ServerMessage,
	type RoomStage,
} from "./index"

const board = await Effect.runPromise(createBaseBoard({ seed: 2025 }))

const placed = (() => {
	let setup = createSetup({ board, seatCount: 3, generation: 4 })
	const first = setup

	for (;;) {
		const { progress } = projectSetup(setup)

		if (progress.kind === "complete") return { first, setup }

		const placement =
			progress.kind === "settlement"
				? // The fixture board always offers a legal vertex.
					{
						kind: "settlement" as const,
						vertex: Option.getOrThrow(Array.head(progress.legalVertices)),
					}
				: // The fixture board always offers a legal edge.
					{ kind: "road" as const, edge: Option.getOrThrow(Array.head(progress.legalEdges)) }

		const result = attemptPlacement({
			setup,
			attempt: { expected: progress.expected, seat: progress.seat, placement },
		})

		// A rejected fixture placement must fail the suite.
		if (result.kind !== "accepted") throw new Error(result.reason.kind)
		setup = result.setup
	}
})()

const accepted = (result: TurnResult) => {
	// A rejected fixture transition must fail the suite.
	if (result.kind !== "accepted") throw new Error(result.reason.kind)

	return result.game
}

const game = (() => {
	const started = Result.getOrThrow(startGame({ setup: placed.setup }))

	// A started game is always deck-pending.
	if (started.progress.kind !== "deck-pending") throw new Error("Expected pending deck")

	const ready = accepted(
		resolveDevelopmentDeck({
			game: started,
			request: started.progress.request,
			deck: standardDeck(),
		}),
	)

	const view = projectFor({ game: ready, viewer: "A" })

	// Seat A opens the game awaiting its roll.
	if (view.turn.kind !== "awaiting-roll") throw new Error("Expected roll")
	const rolled = accepted(attemptTurn({ game: ready, attempt: view.turn.roll }))

	// A roll leaves the game roll-pending.
	if (rolled.progress.kind !== "running" || rolled.progress.activity.kind !== "roll-pending")
		throw new Error("Expected pending roll")

	return accepted(
		resolveRoll({ game: rolled, request: rolled.progress.activity.request, dice: [3, 5] }),
	)
})()

const playing = (viewer: SeatId): RoomStage => ({
	kind: "playing",
	viewer,
	board,
	view: projectFor({ game, viewer }),
	action: Option.none(),
})

const encodeServer = Schema.encodeSync(ServerFrame)

const occurrences = (text: string, needle: string) => Str.split(needle)(text).length - 1

const decodeServer = Schema.decodeUnknownSync(ServerFrame)

const serverEqual = Schema.toEquivalence(ServerMessage)

const clientEqual = Schema.toEquivalence(ClientMessage)

const endTurn = (() => {
	const turn = projectFor({ game, viewer: "A" }).turn

	// After the fixture roll seat A holds ordinary actions.
	if (turn.kind !== "actions") throw new Error("Expected actions")

	return turn.endTurn satisfies TurnAttempt
})()

const serverMessages: readonly ServerMessage[] = [
	{
		kind: "snapshot",
		clocks: [],
		absent: [],
		bots: [],
		profiles: [],
		colors: standardColors,
		settings: standardSettings,
		blocked: [],
		version: 0,
		stage: {
			kind: "lobby",
			viewer: "B",
			host: "A",
			board,
			seats: [
				{ id: "A", claimed: true },
				{ id: "B", claimed: true },
				{ id: "C", claimed: false },
				{ id: "D", claimed: false },
			],
		},
	},
	{
		kind: "snapshot",
		clocks: [],
		absent: [],
		bots: [],
		profiles: [],
		colors: standardColors,
		settings: standardSettings,
		blocked: [],
		version: 3,
		stage: {
			kind: "setup",
			viewer: "A",
			board,
			view: projectPlacement({ setup: placed.first, viewer: "A" }),
		},
	},
	{
		kind: "snapshot",
		clocks: [],
		absent: [],
		bots: [],
		profiles: [],
		colors: standardColors,
		settings: standardSettings,
		blocked: [],
		version: 3,
		stage: {
			kind: "setup",
			viewer: "C",
			board,
			view: projectPlacement({ setup: placed.first, viewer: "C" }),
		},
	},
	{
		kind: "snapshot",
		clocks: [],
		absent: [],
		bots: [],
		profiles: [],
		colors: standardColors,
		settings: standardSettings,
		blocked: [],
		version: 20,
		stage: playing("A"),
	},
	{
		kind: "snapshot",
		version: 20,
		stage: playing("C"),
		absent: ["D"],
		bots: ["B"],
		profiles: [],
		colors: standardColors,
		settings: standardSettings,
		blocked: ["A", "B"],
		clocks: [
			{
				decision: "discard",
				seats: ["B", "C"],
				timer: { kind: "running", deadline: 1_700_000_015_000, left: 15_000 },
			},
			{ decision: "turn", seats: ["A"], timer: { kind: "paused", left: 60_000 } },
			{ decision: "placement", seats: ["D"], timer: { kind: "bot" } },
		],
	},
	{ kind: "accepted", id: 7 },
	{ kind: "next-room" },
	{ kind: "rejected", id: Option.none(), reason: { kind: "malformed" } },
	{ kind: "rejected", id: Option.some(8), reason: { kind: "wrong-seat" } },
	{ kind: "rejected", id: Option.some(9), reason: { kind: "setup", reason: { kind: "stale" } } },
	{
		kind: "rejected",
		id: Option.some(10),
		reason: { kind: "turn", reason: { kind: "stale-token" } },
	},
	{ kind: "rejected", id: Option.some(11), reason: { kind: "not-removable" } },
	{ kind: "rejected", id: Option.some(12), reason: { kind: "full" } },
	{ kind: "rejected", id: Option.some(13), reason: { kind: "settings-changed" } },
]

const clientMessages: readonly ClientMessage[] = [
	{ kind: "start", id: 1, settings: Option.none() },
	{ kind: "start", id: 1, settings: Option.some(standardSettings) },
	{
		kind: "submit",
		id: 2,
		attempt: {
			expected: { generation: 4, step: 0 },
			seat: "A",
			placement: {
				kind: "settlement",
				vertex: Option.getOrThrow(Array.head(board.vertices)).id,
			},
		},
	},
	{ kind: "submit", id: 3, attempt: endTurn },
	{ kind: "remove", id: 4, seat: "B" },
	{ kind: "add-bot", id: 5 },
	{ kind: "block-trades", id: 6, seats: ["A", "D"], blocked: true },
]

/** Every property path reachable from a schema, with each AST node reached. */
const reachable = (root: SchemaAST.AST) => {
	const nodes = new Set<SchemaAST.AST>()
	const paths: string[] = []

	const visit = (ast: SchemaAST.AST, path: string) => {
		if (nodes.has(ast)) return
		nodes.add(ast)

		for (const link of ast.encoding ?? []) visit(link.to, path)

		if (SchemaAST.isObjects(ast)) {
			for (const property of ast.propertySignatures) {
				const at = `${path}.${String(property.name)}`
				paths.push(at)
				visit(property.type, at)
			}

			for (const index of ast.indexSignatures) visit(index.type, `${path}[*]`)
		} else if (SchemaAST.isArrays(ast)) {
			for (const element of [...ast.elements, ...ast.rest]) visit(element, `${path}[]`)
		} else if (SchemaAST.isUnion(ast)) {
			for (const member of ast.types) visit(member, path)
		} else if (SchemaAST.isDeclaration(ast)) {
			for (const parameter of ast.typeParameters) visit(parameter, path)
		} else if (SchemaAST.isSuspend(ast)) visit(ast.thunk(), path)
	}

	visit(root, "")

	return { nodes, paths }
}

describe("room settings", () => {
	const accepts = Schema.is(RoomSettings)

	it("take a turn timer in steps of five seconds, from 10 to 240", () => {
		for (const [turnSeconds, good] of [
			[10, true],
			[15, true],
			[240, true],
			[5, false],
			[12, false],
			[245, false],
		] as const)
			expect(accepts({ ...standardSettings, turnSeconds })).toBe(good)
	})

	it("travel whole in the host's message, which a wrong value makes unreadable", () => {
		const message = { kind: "configure", id: 1, settings: standardSettings } as const
		const read = Schema.decodeUnknownOption(ClientMessage)

		expect(read(message)).toEqual(Option.some(message))
		expect(read({ ...message, settings: { ...standardSettings, pointsToWin: 15 } })).toEqual(
			Option.none(),
		)
	})
})

describe("server messages", () => {
	it("round-trip every variant through the JSON frame codec", () => {
		for (const message of serverMessages) {
			const text = encodeServer(message)
			const decoded = decodeServer(text)
			expect(serverEqual(decoded, message)).toBe(true)
			expect(encodeServer(decoded)).toBe(text)
		}
	})

	it("refuse an encoded Game wherever a stage could appear", () => {
		const encoded = Schema.encodeSync(Schema.toCodecJson(Game))(game)

		for (const candidate of [
			encoded,
			{
				kind: "snapshot",
				clocks: [],
				absent: [],
				bots: [],
				profiles: [],
				colors: standardColors,
				settings: standardSettings,
				blocked: [],
				version: 1,
				stage: encoded,
			},
			{
				kind: "snapshot",
				clocks: [],
				absent: [],
				bots: [],
				profiles: [],
				colors: standardColors,
				settings: standardSettings,
				blocked: [],
				version: 1,
				stage: { kind: "playing", viewer: "A", board, view: encoded },
			},
		])
			expect(Result.isFailure(Schema.decodeUnknownResult(ServerMessage)(candidate))).toBe(true)
	})

	it("cannot carry another seat's hand", () => {
		const own = encodeServer({
			kind: "snapshot",
			clocks: [],
			absent: [],
			bots: [],
			profiles: [],
			colors: standardColors,
			settings: standardSettings,
			blocked: [],
			version: 1,
			stage: playing("A"),
		})

		// Seat B's projection relabelled for seat A: the stage's viewer and its only hand disagree.
		const relabelled = {
			kind: "snapshot",
			clocks: [],
			absent: [],
			bots: [],
			profiles: [],
			colors: standardColors,
			settings: standardSettings,
			blocked: [],
			version: 1,
			stage: { ...playing("B"), viewer: "A" },
		}

		expect(Result.isFailure(Schema.decodeUnknownResult(ServerMessage)(relabelled))).toBe(true)

		expect(() =>
			Schema.encodeSync(ServerMessage)({
				kind: "snapshot",
				clocks: [],
				absent: [],
				bots: [],
				profiles: [],
				colors: standardColors,
				settings: standardSettings,
				blocked: [],
				version: 1,
				stage: { ...playing("B"), viewer: "A" },
			}),
		).toThrow()

		// A server bug that copied full seats into the view still encodes only counts.
		const view = projectFor({ game, viewer: "A" })

		const leaky = {
			...view,
			seats: Array.map(view.seats, (seat, index) => ({ ...seat, hand: game.seats[index]?.hand })),
			progress: game.progress,
		}

		const text = encodeServer({
			kind: "snapshot",
			clocks: [],
			absent: [],
			bots: [],
			profiles: [],
			colors: standardColors,
			settings: standardSettings,
			blocked: [],
			version: 1,
			stage: { kind: "playing", viewer: "A", board, view: leaky, action: Option.none() },
		})

		expect(occurrences(text, '"hand"')).toBe(1)
		expect(text).not.toContain('"progress"')
		expect(text).not.toContain('"remaining"')
		expect(occurrences(own, '"hand"')).toBe(1)
	})

	it("reaches a hand or held development cards only through the viewer's own seat", () => {
		const { paths } = reachable(ServerMessage.ast)
		const hands = Array.filter(paths, Str.endsWith(".hand"))
		const held = Array.filter(paths, path => /\.(ready|new)$/.test(path))

		expect(hands.length).toBeGreaterThan(0)
		expect(Array.filter(hands, path => !Str.endsWith(".own.hand")(path))).toEqual([])
		expect(held.length).toBeGreaterThan(0)
		expect(Array.filter(held, path => !Str.includes(".own.development.")(path))).toEqual([])
		// The deck's `remaining`, activities, and draw requests never appear.
		expect(
			Array.filter(paths, path => /\.(remaining|activity|request|placements)$/.test(path)),
		).toEqual([])
	})

	it("reaches no server-only engine schema", () => {
		const { nodes } = reachable(ServerMessage.ast)

		for (const forbidden of [
			Game,
			GameProgress,
			Activity,
			TurnResult,
			Setup,
			SetupProjection,
			DrawView,
		])
			expect(nodes.has(forbidden.ast)).toBe(false)

		// The walk does reach the schemas a snapshot is built from.
		expect(nodes.has(PlayingStage.ast)).toBe(true)
	})
})

describe("client messages", () => {
	it("round-trip every variant through the JSON frame codec", () => {
		for (const message of clientMessages) {
			const text = Schema.encodeSync(ClientFrame)(message)
			expect(clientEqual(Schema.decodeSync(ClientFrame)(text), message)).toBe(true)
		}
	})

	it("reject unknown kinds and malformed attempts", () => {
		for (const text of [
			"{not json",
			'{"kind":"explode","id":1}',
			'{"kind":"submit","id":1,"attempt":{"kind":"roll"}}',
			'{"kind":"start","id":-1}',
		])
			expect(Result.isFailure(Schema.decodeResult(ClientFrame)(text))).toBe(true)
	})
})

describe("join marker", () => {
	const code = RoomCode.make("abcdefghijklmnopqrstuvwxyz")

	it("is carried by the join path only, read from a path or a full URL", () => {
		expect(joinRequested(roomPaths.join(code))).toBe(true)
		expect(joinRequested(`ws://localhost:5199${roomPaths.join(code)}`)).toBe(true)
		expect(joinRequested(roomPaths.socket(code))).toBe(false)
		expect(joinRequested(`ws://localhost:5199${roomPaths.socket(code)}`)).toBe(false)
	})

	it("needs the exact marker value", () => {
		expect(joinRequested(`${roomPaths.socket(code)}?join=0`)).toBe(false)
		expect(joinRequested(`${roomPaths.socket(code)}?join`)).toBe(false)
		expect(joinRequested(`${roomPaths.socket(code)}?other=1&join=1`)).toBe(true)
	})
})
