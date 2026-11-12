import type { BoardAttempt } from "./board-renderer"
import { projectLocalDevelopment, attemptTurn } from "@settle/game-engine"
import { standardDeck } from "@settle/game-engine"
import { Game, GameRevision, startGame, projectGame } from "@settle/game-engine"
import { attemptPlacement, createSetup, projectSetup } from "@settle/game-engine"
import { createBaseBoard } from "@settle/game-model"
import { Schema, Result, Array, Deferred, Effect, Fiber, MutableHashMap, Option } from "effect"
import { Texture, Graphics, FederatedPointerEvent, EventBoundary } from "pixi.js"
import { describe, expect, it } from "vite-plus/test"
import { initializeFixtureDeck } from "../../../packages/game-engine/src/deck-fixture"
import { developmentGame } from "../test/development-fixture"
import { completedSetup } from "../test/game-fixture"
import { makeBoardScene } from "./board-scene"
import { acquireInitialized } from "./pixi-board"
import { gamePieces } from "./session-view"
import { setupPieces } from "./session-view"

const board = await Effect.runPromise(createBaseBoard({ seed: 2025 }))

const pieceTextures = {
	red: { road: new Texture(), settlement: new Texture(), city: new Texture() },
	blue: { road: new Texture(), settlement: new Texture(), city: new Texture() },
	orange: { road: new Texture(), settlement: new Texture(), city: new Texture() },
	white: { road: new Texture(), settlement: new Texture(), city: new Texture() },
}

const makeScene = (attempted: (attempt: BoardAttempt) => void = () => {}) =>
	makeBoardScene({
		tileTextures: {
			forest: Texture.WHITE,
			pasture: Texture.WHITE,
			fields: Texture.WHITE,
			hills: Texture.WHITE,
			mountains: Texture.WHITE,
			desert: Texture.WHITE,
		},
		robberTexture: Texture.WHITE,
		pieceTextures,
		attempted,
	})

describe("retained board scene", () => {
	it("retains cloned artwork and changes only affected nodes", () => {
		const scene = makeScene()
		scene.present(
			board,
			false,
			setupPieces({
				setup: projectSetup(createSetup({ board, seatCount: 3, generation: 0 })),
				robber: board.robber,
			}),
		)
		const hex = Array.getUnsafe(board.hexes, 0)
		// Missing rendered tiles must fail the scene test.
		const tile = Option.getOrThrow(MutableHashMap.get(scene.tiles, hex.id))
		const number = Array.head(tile.numbers.children)
		const port = Array.getUnsafe(board.ports, 0)
		// Missing rendered ports must fail the scene test.
		const portNode = Option.getOrThrow(MutableHashMap.get(scene.ports, port.id)).node
		const artwork = Array.head(portNode.children)
		const robber = scene.robber
		const topology = Array.getUnsafe(scene.root.children, 3).children[0]
		scene.present(
			structuredClone(board),
			true,
			setupPieces({
				setup: projectSetup(createSetup({ board, seatCount: 3, generation: 0 })),
				robber: board.robber,
			}),
		)
		// Missing rendered tiles must fail the scene test.
		expect(Option.getOrThrow(MutableHashMap.get(scene.tiles, hex.id))).toBe(tile)
		// Abort the test if the fixture has no required candidate.
		expect(Option.getOrThrow(Array.head(tile.numbers.children))).toBe(Option.getOrThrow(number))
		// Abort the test if the fixture has no required candidate.
		expect(Option.getOrThrow(Array.head(portNode.children))).toBe(Option.getOrThrow(artwork))
		expect(Array.getUnsafe(scene.root.children, 3).children[0]).toBe(topology)

		const next = {
			...board,
			ports: board.ports.slice(1),
			hexes: Array.map(board.hexes, item =>
				item.id === hex.id ? { ...item, face: { terrain: "desert" as const } } : item,
			),
		}

		scene.present(
			next,
			true,
			setupPieces({
				setup: projectSetup(createSetup({ board, seatCount: 3, generation: 0 })),
				robber: hex.id,
			}),
		)
		expect(scene.robber).toBe(robber)
		expect(robber.position.x).toBe(tile.node.position.x)
		expect(tile.numbers.children).toHaveLength(0)
		expect(portNode.destroyed).toBe(true)
		scene.present(
			{ ...next, hexes: next.hexes.slice(1) },
			false,
			setupPieces({
				setup: projectSetup(createSetup({ board, seatCount: 3, generation: 0 })),
				robber: board.robber,
			}),
		)
		expect(tile.node.destroyed).toBe(true)
		scene.root.destroy({ children: true })
	})
	it("upserts changed ports and board faces without replacing retained containers", () => {
		const scene = makeScene()
		scene.present(
			board,
			false,
			setupPieces({
				setup: projectSetup(createSetup({ board, seatCount: 3, generation: 0 })),
				robber: board.robber,
			}),
		)
		const port = Array.getUnsafe(board.ports, 0)
		// Missing rendered ports must fail the scene test.
		const node = Option.getOrThrow(MutableHashMap.get(scene.ports, port.id)).node
		const artwork = Array.getUnsafe(node.children, 0)

		const changedTrade =
			port.trade.kind === "generic"
				? { kind: "resource" as const, ratio: 2 as const, resource: "ore" as const }
				: { kind: "generic" as const, ratio: 3 as const }

		const changedPort = { ...port, trade: changedTrade }
		scene.present(
			{ ...board, ports: [changedPort] },
			false,
			setupPieces({
				setup: projectSetup(createSetup({ board, seatCount: 3, generation: 0 })),
				robber: board.robber,
			}),
		)
		// Missing rendered ports must fail the scene test.
		expect(Option.getOrThrow(MutableHashMap.get(scene.ports, port.id)).node).toBe(node)
		expect(artwork.destroyed).toBe(true)
		scene.present(
			board,
			false,
			setupPieces({
				setup: projectSetup(createSetup({ board, seatCount: 3, generation: 0 })),
				robber: board.robber,
			}),
		)
		expect(MutableHashMap.size(scene.ports)).toBe(board.ports.length)
		// Missing rendered ports must fail the scene test.
		expect(Option.getOrThrow(MutableHashMap.get(scene.ports, port.id)).node).toBe(node)
		scene.root.destroy({ children: true })
	})

	const ready = Deferred.makeUnsafe<boolean>()
	const started = Deferred.makeUnsafe<boolean>()

	const initialize = () =>
		Effect.runPromise(
			Deferred.succeed(started, true).pipe(Effect.andThen(Deferred.await(ready)), Effect.asVoid),
		)

	it("owns late initialization after interruption and releases on failure", () =>
		Effect.runPromise(
			Effect.gen(function* () {
				const destroyed: string[] = []

				const work = yield* Effect.forkChild(
					Effect.scoped(
						acquireInitialized({
							create: () => "app",
							initialize,
							destroy: value => {
								destroyed.push(value)
							},
						}),
					),
				)

				yield* Deferred.await(started)
				const interrupted = yield* Effect.forkChild(Fiber.interrupt(work))
				expect(destroyed).toEqual([])
				yield* Deferred.succeed(ready, true)
				yield* Fiber.join(interrupted)
				expect(destroyed).toEqual(["app"])
				yield* Effect.scoped(
					acquireInitialized({
						create: () => "failed",
						initialize: () => Promise.reject(new Error("init")),
						destroy: value => {
							destroyed.push(value)
						},
					}),
				).pipe(Effect.ignore)
				expect(destroyed).toEqual(["app", "failed"])
			}),
		))
})

for (const seatCount of [3, 4] as const) {
	it(`retains complete ${seatCount}-seat occupancy and ownership across cloned and skipped projections`, () => {
		const scene = makeScene()
		let setup = createSetup({ board, seatCount, generation: 0 })

		for (let step = 0; step < 4 * seatCount; step++) {
			const progress = projectSetup(setup).progress

			// Abort the test when the fixture does not reach the required state.
			if (progress.kind === "complete") throw new Error("Early completion")

			const placement =
				progress.kind === "settlement"
					? { kind: "settlement" as const, vertex: Array.getUnsafe(progress.legalVertices, 0) }
					: { kind: "road" as const, edge: Array.getUnsafe(progress.legalEdges, 0) }

			const result = attemptPlacement({
				setup,
				attempt: { expected: progress.expected, seat: progress.seat, placement },
			})

			// A rejected fixture action must abort the test.
			if (result.kind !== "accepted") throw new Error(result.reason.kind)
			setup = result.setup
		}

		const view = projectSetup(setup)
		scene.present(board, false, setupPieces({ setup: view, robber: board.robber }))
		expect(scene.pieces.buildings.children).toHaveLength(2 * seatCount)
		expect(scene.pieces.roads.children).toHaveLength(2 * seatCount)
		expect(scene.pieces.targets.children).toHaveLength(0)

		for (const owned of view.settlements) {
			// A missing fixture seat must fail the test.
			const color = Option.getOrThrow(
				Array.findFirst(view.seats, seat => seat.id === owned.seat),
			).color

			// A missing piece sprite must fail this rendering assertion.
			const sprite = Option.getOrThrow(
				Array.findFirst(scene.pieces.buildings.children, sprite => sprite.label === owned.vertex),
			)

			expect(sprite.texture).toBe(pieceTextures[color].settlement)
			expect(sprite.anchor.x).toBeCloseTo(40 / 92)
			expect(sprite.anchor.y).toBeCloseTo(46 / 76)
		}

		for (const owned of view.roads) {
			// A missing fixture seat must fail the test.
			const color = Option.getOrThrow(
				Array.findFirst(view.seats, seat => seat.id === owned.seat),
			).color

			expect(
				// A missing piece sprite must fail this rendering assertion.
				Option.getOrThrow(
					Array.findFirst(scene.pieces.roads.children, sprite => sprite.label === owned.edge),
				).texture,
			).toBe(pieceTextures[color].road)
		}

		const sprites = [...scene.pieces.roads.children, ...scene.pieces.buildings.children]
		scene.present(
			structuredClone(board),
			false,
			setupPieces({ setup: structuredClone(view), robber: board.robber }),
		)

		for (const [index, sprite] of [
			...scene.pieces.roads.children,
			...scene.pieces.buildings.children,
		].entries())
			expect(sprite).toBe(sprites[index])

		for (const sprite of scene.pieces.roads.children) {
			// Missing referenced board geometry must fail the test.
			const edge = Option.getOrThrow(Array.findFirst(board.edges, edge => edge.id === sprite.label))

			// Missing referenced board geometry must fail the test.
			const a = Option.getOrThrow(
				Array.findFirst(board.vertices, v => v.id === edge.vertices[0]),
			).point

			// Missing referenced board geometry must fail the test.
			const b = Option.getOrThrow(
				Array.findFirst(board.vertices, v => v.id === edge.vertices[1]),
			).point

			expect(sprite.x).toBeCloseTo(((((a.x + b.x) / 2) * Math.sqrt(3)) / 2) * 58)
			expect(sprite.y).toBeCloseTo(((a.y + b.y) / 2) * 29)
			expect(sprite.rotation).toBeCloseTo(
				Math.atan2((b.y - a.y) * 29, (((b.x - a.x) * Math.sqrt(3)) / 2) * 58),
			)
			expect(sprite.anchor.x).toBeCloseTo(41 / 92)
			expect(sprite.anchor.y).toBeCloseTo(48 / 76)
		}

		scene.present(
			board,
			false,
			setupPieces({
				setup: projectSetup(createSetup({ board, seatCount, generation: 1 })),
				robber: board.robber,
			}),
		)
		expect(scene.pieces.roads.children).toHaveLength(0)
		expect(scene.pieces.buildings.children).toHaveLength(0)
		expect(Array.every(sprites, sprite => sprite.destroyed)).toBe(true)
		scene.root.destroy({ children: true })
	})
}

it("captures the presented token, keeps clone targets, and cancels replaced gestures", () => {
	const attempts: BoardAttempt[] = []
	const scene = makeScene(attempt => attempts.push(attempt))
	const setup = createSetup({ board, seatCount: 4, generation: 0 })
	const view = projectSetup(setup)
	scene.present(board, false, setupPieces({ setup: view, robber: board.robber }))
	const target = Array.getUnsafe(scene.pieces.targets.children, 0)
	const event = new FederatedPointerEvent(new EventBoundary(scene.root))
	event.pointerId = 7

	for (const button of [1, 2]) {
		event.button = button
		target.emit("pointerdown", event)
		target.emit("pointerup", event)
	}

	expect(attempts).toHaveLength(0)
	event.button = 0
	target.emit("pointerdown", event)
	scene.present(
		structuredClone(board),
		true,
		setupPieces({ setup: structuredClone(view), robber: board.robber }),
	)
	expect(Array.getUnsafe(scene.pieces.targets.children, 0)).toBe(target)
	target.emit("pointerup", event)
	expect(attempts).toHaveLength(1)
	expect(attempts[0]?.attempt.expected).toEqual({ generation: 0, step: 0 })
	target.emit("pointerdown", event)
	scene.present(
		board,
		false,
		setupPieces({
			setup: projectSetup(createSetup({ board, seatCount: 4, generation: 1 })),
			robber: board.robber,
		}),
	)
	Array.getUnsafe(scene.pieces.targets.children, 0).emit("pointerup", event)
	expect(attempts).toHaveLength(1)
	const next = Array.getUnsafe(scene.pieces.targets.children, 0)
	next.emit("pointerdown", event)
	scene.pieces.cancel()
	next.emit("pointerup", event)
	expect(attempts).toHaveLength(1)
	expect(next).toBeInstanceOf(Graphics)
	scene.root.destroy({ children: true })
	expect(next.listenerCount("pointerdown")).toBe(0)
})

it("upgrades a retained vertex sprite to city and converges from skipped and cloned snapshots", () => {
	// Abort the fixture if completed setup cannot start a game.
	const game = initializeFixtureDeck(Result.getOrThrow(startGame({ setup: completedSetup(3) })))
	const before = gamePieces({ game: projectGame({ game }), kind: "city" })
	const scene = makeScene()
	scene.present(board, false, before)
	const original = scene.pieces.buildings.children[0]!

	const upgraded = Schema.decodeSync(Game)({
		...game,
		buildings: Array.map(game.buildings, (piece, index) =>
			index === 0 ? { ...piece, kind: "city" } : piece,
		),
	})

	const after = gamePieces({ game: projectGame({ game: upgraded }), kind: "city" })
	scene.present(board, false, after)
	expect(scene.pieces.buildings.children[0]).toBe(original)
	expect(original.texture).toBe(pieceTextures.red.city)
	expect(original.scale.x).toBeCloseTo(0.3)
	scene.present(structuredClone(board), false, structuredClone(after))
	expect(scene.pieces.buildings.children[0]).toBe(original)
	const skipped = makeScene()
	skipped.present(board, false, after)
	expect(skipped.pieces.buildings.children[0]!.texture).toBe(pieceTextures.red.city)
	scene.root.destroy({ children: true })
	skipped.root.destroy({ children: true })
})

it("retains the live robber across equal, cloned, skipped, resized and reset presentations", () => {
	const scene = makeScene()
	// Abort the fixture if completed setup cannot start a game.
	const game = initializeFixtureDeck(Result.getOrThrow(startGame({ setup: completedSetup(3) })))
	const initial = gamePieces({ game: projectGame({ game }), kind: "road" })
	scene.present(game.board, false, initial)
	const sprite = scene.robber
	const hex = Array.getUnsafe(game.board.hexes, 0)
	// Missing rendered tiles must fail the scene test.
	const tile = Option.getOrThrow(MutableHashMap.get(scene.tiles, hex.id)).node

	// Missing rendered ports must fail the scene test.
	const port = Option.getOrThrow(
		MutableHashMap.get(scene.ports, Array.getUnsafe(game.board.ports, 0).id),
	).node

	const moved = gamePieces({
		game: projectGame({ game: Game.make({ ...game, robber: hex.id }) }),
		kind: "road",
	})

	for (const topology of [false, true]) {
		scene.root.scale.set(0.6)
		scene.present(game.board, topology, moved)
		scene.present(structuredClone(game.board), topology, structuredClone(moved))
		expect(scene.robber).toBe(sprite)
		expect(sprite.visible).toBe(true)
		expect(sprite.position.x).toBe(tile.position.x)
		expect(sprite.position.y).toBe(tile.position.y)
		// Missing rendered tiles must fail the scene test.
		expect(Option.getOrThrow(MutableHashMap.get(scene.tiles, hex.id)).node).toBe(tile)
		expect(
			// Missing rendered ports must fail the scene test.
			Option.getOrThrow(MutableHashMap.get(scene.ports, Array.getUnsafe(game.board.ports, 0).id))
				.node,
		).toBe(port)
	}

	const reset = setupPieces({
		setup: projectSetup(
			createSetup({ board: game.board, seatCount: 4, generation: game.generation + 2 }),
		),
		robber: game.board.robber,
	})

	scene.present(game.board, false, reset)
	// Missing rendered tiles must fail the scene test.
	const desert = Option.getOrThrow(MutableHashMap.get(scene.tiles, game.board.robber)).node
	expect(scene.robber).toBe(sprite)
	expect(sprite.position.x).toBe(desert.position.x)
	expect(sprite.position.y).toBe(desert.position.y)
	scene.present({ ...game.board, hexes: [] }, false, reset)
	expect(sprite.visible).toBe(false)
	scene.present(game.board, false, moved)
	expect(sprite.visible).toBe(true)
	expect(sprite.position.x).toBe(
		// Missing rendered tiles must fail the scene test.
		Option.getOrThrow(MutableHashMap.get(scene.tiles, hex.id)).node.position.x,
	)
	scene.root.destroy({ children: true })
})

it("captures native hex attempts across equal clones and cancels on revision changes", () => {
	const attempts: BoardAttempt[] = []
	const scene = makeScene(attempt => attempts.push(attempt))
	// Abort the fixture if completed setup cannot start a game.
	const base = initializeFixtureDeck(Result.getOrThrow(startGame({ setup: completedSetup(3) })))

	const game = Game.make({
		...base,
		progress: {
			kind: "running",
			remaining: standardDeck(),
			turn: { seat: "C", timing: { kind: "after-roll", dice: [3, 4] }, actionCardUsed: false },
			activity: { kind: "moving-robber", cause: "seven" },
		},
	})

	const pieces = gamePieces({ game: projectGame({ game }), kind: "road" })
	scene.present(board, false, pieces)
	const target = Array.getUnsafe(scene.pieces.targets.children, 0)
	const event = new FederatedPointerEvent(new EventBoundary())
	event.button = 0
	event.pointerId = 1
	target.emit("pointerdown", event)
	scene.present(structuredClone(board), true, structuredClone(pieces))
	target.emit("pointerup", event)
	expect(attempts).toEqual([pieces.targets[0]])
	const hex = Array.getUnsafe(board.hexes, 0)
	expect(target.position.x).toBeCloseTo((Math.sqrt(3) / 2) * 58 * (2 * hex.axial.q + hex.axial.r))
	target.emit("pointerdown", event)

	const next = gamePieces({
		game: projectGame({
			game: Game.make({ ...game, revision: GameRevision.make(game.revision + 1) }),
		}),
		kind: "city",
	})

	scene.present(board, false, next)
	Array.getUnsafe(scene.pieces.targets.children, 0).emit("pointerup", event)
	expect(attempts).toHaveLength(1)
	scene.root.destroy({ children: true })
})

it("captures free roads across clones and cancels first-road, skipped, resize and reset gestures", () => {
	const game = developmentGame({ card: "road-building", beforeRoll: true })

	// Abort the fixture if its required playable card is unavailable.
	const play = Option.getOrThrow(
		// Abort the test if the fixture seat has no development hand.
		Array.head(Option.getOrThrow(projectLocalDevelopment({ game, seat: "A" })).plays),
	)

	const committed = attemptTurn({ game, attempt: play })

	// A rejected fixture action must abort the test.
	if (committed.kind !== "accepted") throw new Error("Expected card commitment")
	const first = gamePieces({ game: projectGame({ game: committed.game }), kind: "road" })
	const captured = Array.getUnsafe(first.targets, 0)

	// Abort the test when the fixture does not reach the required state.
	if (captured.kind !== "free-road") throw new Error("Expected free road envelope")
	const result = attemptTurn({ game: committed.game, attempt: captured.attempt })

	// A rejected fixture action must abort the test.
	if (result.kind !== "accepted") throw new Error("Expected first road")
	const second = gamePieces({ game: projectGame({ game: result.game }), kind: "road" })
	const attempts: BoardAttempt[] = []
	const scene = makeScene(attempt => attempts.push(attempt))
	scene.present(board, false, first)
	const target = Array.getUnsafe(scene.pieces.targets.children, 0)
	const event = new FederatedPointerEvent(new EventBoundary(scene.root))
	event.pointerId = 11
	event.button = 0
	target.emit("pointerdown", event)
	scene.present(structuredClone(board), false, structuredClone(first))
	target.emit("pointerup", event)
	expect(attempts).toEqual([captured])
	target.emit("pointerdown", event)
	scene.present(board, false, second)
	Array.getUnsafe(scene.pieces.targets.children, 0).emit("pointerup", event)
	expect(attempts).toEqual([captured])
	const next = Array.getUnsafe(scene.pieces.targets.children, 0)
	next.emit("pointerdown", event)
	scene.pieces.cancel()
	next.emit("pointerup", event)
	expect(attempts).toEqual([captured])
	const skipped = makeScene()
	skipped.present(structuredClone(board), false, structuredClone(second))
	expect(skipped.pieces.targets.children.length).toBe(second.targets.length)
	next.emit("pointerdown", event)
	scene.present(board, false, { ...second, generation: second.generation + 1, targets: [] })
	next.emit("pointerup", event)
	expect(attempts).toEqual([captured])
	scene.root.destroy({ children: true })
	skipped.root.destroy({ children: true })
})
