import { attemptPlacement, createSetup, Game, projectSetup, startGame } from "@settle/game-engine"
import { createBaseBoard } from "@settle/game-model"
import { Schema, Result, Array, Deferred, Effect, Fiber, MutableHashMap, Option } from "effect"
import { Texture } from "pixi.js"
import { describe, expect, it } from "vite-plus/test"
import { initializeFixtureDeck } from "../../../../packages/game-engine/src/deck-fixture"
import { actingView } from "../../../../packages/game-engine/src/view-fixture"
import { completedSetup } from "../../test/game-fixture"
import { gamePieces, setupPieces } from "../app/screen"
import { makeBoardScene } from "./board-scene"
import { acquireInitialized } from "./pixi-board"

const board = await Effect.runPromise(createBaseBoard({ seed: 2025 }))

const pieceTextures = {
	red: { road: new Texture(), settlement: new Texture(), city: new Texture() },
	blue: { road: new Texture(), settlement: new Texture(), city: new Texture() },
	orange: { road: new Texture(), settlement: new Texture(), city: new Texture() },
	white: { road: new Texture(), settlement: new Texture(), city: new Texture() },
}

const makeScene = () =>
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
	})

describe("retained board scene", () => {
	it("retains cloned artwork and changes only affected nodes", () => {
		const scene = makeScene()
		scene.present(
			board,
			setupPieces({
				setup: projectSetup(createSetup({ board, seatCount: 3, generation: 0 })),
				robber: board.robber,
			}),
		)
		const hex = Array.getUnsafe(board.hexes, 0)
		// Missing rendered tiles must fail the scene test.
		const tile = scene.tiles.pipe(MutableHashMap.get(hex.id), Option.getOrThrow)
		const number = Array.head(tile.numbers.children)
		const port = Array.getUnsafe(board.ports, 0)
		// Missing rendered ports must fail the scene test.
		const portNode = scene.ports.pipe(MutableHashMap.get(port.id), Option.getOrThrow).node
		const artwork = Array.head(portNode.children)
		const robber = scene.robber
		scene.present(
			structuredClone(board),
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

		const next = {
			...board,
			ports: board.ports.slice(1),
			hexes: Array.map(board.hexes, item =>
				item.id === hex.id ? { ...item, face: { terrain: "desert" as const } } : item,
			),
		}

		scene.present(
			next,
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
			setupPieces({
				setup: projectSetup(createSetup({ board, seatCount: 3, generation: 0 })),
				robber: board.robber,
			}),
		)
		const port = Array.getUnsafe(board.ports, 0)
		// Missing rendered ports must fail the scene test.
		const node = scene.ports.pipe(MutableHashMap.get(port.id), Option.getOrThrow).node
		const artwork = Array.getUnsafe(node.children, 0)

		const changedTrade =
			port.trade.kind === "generic"
				? { kind: "resource" as const, ratio: 2 as const, resource: "ore" as const }
				: { kind: "generic" as const, ratio: 3 as const }

		const changedPort = { ...port, trade: changedTrade }
		scene.present(
			{ ...board, ports: [changedPort] },
			setupPieces({
				setup: projectSetup(createSetup({ board, seatCount: 3, generation: 0 })),
				robber: board.robber,
			}),
		)
		// Missing rendered ports must fail the scene test.
		expect(scene.ports.pipe(MutableHashMap.get(port.id), Option.getOrThrow).node).toBe(node)
		expect(artwork.destroyed).toBe(true)
		scene.present(
			board,
			setupPieces({
				setup: projectSetup(createSetup({ board, seatCount: 3, generation: 0 })),
				robber: board.robber,
			}),
		)
		expect(MutableHashMap.size(scene.ports)).toBe(board.ports.length)
		// Missing rendered ports must fail the scene test.
		expect(scene.ports.pipe(MutableHashMap.get(port.id), Option.getOrThrow).node).toBe(node)
		scene.root.destroy({ children: true })
	})

	const ready = Deferred.makeUnsafe<boolean>()
	const started = Deferred.makeUnsafe<boolean>()

	const initialize = () =>
		started.pipe(
			Deferred.succeed(true),
			Effect.andThen(Deferred.await(ready)),
			Effect.asVoid,
			Effect.runPromise,
		)

	it("owns late initialization after interruption and releases on failure", () =>
		Effect.runPromise(
			Effect.gen(function* () {
				const destroyed: string[] = []

				const work = yield* acquireInitialized({
					create: () => "app",
					initialize,
					destroy: value => {
						destroyed.push(value)
					},
				}).pipe(Effect.scoped, Effect.forkChild)

				yield* Deferred.await(started)
				const interrupted = yield* work.pipe(Fiber.interrupt, Effect.forkChild)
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
		scene.present(board, setupPieces({ setup: view, robber: board.robber }))
		expect(scene.pieces.buildings.children).toHaveLength(2 * seatCount)
		expect(scene.pieces.roads.children).toHaveLength(2 * seatCount)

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

it("upgrades a retained vertex sprite to city and converges from skipped and cloned snapshots", () => {
	// Abort the fixture if completed setup cannot start a game.
	const game = startGame({ setup: completedSetup(3) }).pipe(
		Result.getOrThrow,
		initializeFixtureDeck,
	)

	const before = gamePieces(actingView(game))
	const scene = makeScene()
	scene.present(board, before)
	const original = scene.pieces.buildings.children[0]!

	const upgraded = Schema.decodeSync(Game)({
		...game,
		buildings: Array.map(game.buildings, (piece, index) =>
			index === 0 ? { ...piece, kind: "city" } : piece,
		),
	})

	const after = gamePieces(actingView(upgraded))
	scene.present(board, after)
	expect(scene.pieces.buildings.children[0]).toBe(original)
	expect(original.texture).toBe(pieceTextures.red.city)
	expect(original.scale.x).toBeCloseTo(0.3)
	scene.present(structuredClone(board), structuredClone(after))
	expect(scene.pieces.buildings.children[0]).toBe(original)
	const skipped = makeScene()
	skipped.present(board, after)
	expect(skipped.pieces.buildings.children[0]!.texture).toBe(pieceTextures.red.city)
	scene.root.destroy({ children: true })
	skipped.root.destroy({ children: true })
})

it("retains the live robber across equal, cloned, skipped, resized and reset presentations", () => {
	const scene = makeScene()

	// Abort the fixture if completed setup cannot start a game.
	const game = startGame({ setup: completedSetup(3) }).pipe(
		Result.getOrThrow,
		initializeFixtureDeck,
	)

	const initial = gamePieces(actingView(game))
	scene.present(game.board, initial)
	const sprite = scene.robber
	const hex = Array.getUnsafe(game.board.hexes, 0)
	// Missing rendered tiles must fail the scene test.
	const tile = scene.tiles.pipe(MutableHashMap.get(hex.id), Option.getOrThrow).node

	// Missing rendered ports must fail the scene test.
	const port = scene.ports.pipe(
		MutableHashMap.get(Array.getUnsafe(game.board.ports, 0).id),
		Option.getOrThrow,
	).node

	const moved = gamePieces(actingView(Game.make({ ...game, robber: hex.id })))

	for (const scale of [0.6, 1]) {
		scene.root.scale.set(scale)
		scene.present(game.board, moved)
		scene.present(structuredClone(game.board), structuredClone(moved))
		expect(scene.robber).toBe(sprite)
		expect(sprite.visible).toBe(true)
		expect(sprite.position.x).toBe(tile.position.x)
		expect(sprite.position.y).toBe(tile.position.y)
		// Missing rendered tiles must fail the scene test.
		expect(scene.tiles.pipe(MutableHashMap.get(hex.id), Option.getOrThrow).node).toBe(tile)
		expect(
			// Missing rendered ports must fail the scene test.
			scene.ports.pipe(
				MutableHashMap.get(Array.getUnsafe(game.board.ports, 0).id),
				Option.getOrThrow,
			).node,
		).toBe(port)
	}

	const reset = setupPieces({
		setup: projectSetup(
			createSetup({ board: game.board, seatCount: 4, generation: game.generation + 2 }),
		),
		robber: game.board.robber,
	})

	scene.present(game.board, reset)
	// Missing rendered tiles must fail the scene test.
	const desert = scene.tiles.pipe(MutableHashMap.get(game.board.robber), Option.getOrThrow).node
	expect(scene.robber).toBe(sprite)
	expect(sprite.position.x).toBe(desert.position.x)
	expect(sprite.position.y).toBe(desert.position.y)
	scene.present({ ...game.board, hexes: [] }, reset)
	expect(sprite.visible).toBe(false)
	scene.present(game.board, moved)
	expect(sprite.visible).toBe(true)
	expect(sprite.position.x).toBe(
		// Missing rendered tiles must fail the scene test.
		scene.tiles.pipe(MutableHashMap.get(hex.id), Option.getOrThrow).node.position.x,
	)
	scene.root.destroy({ children: true })
})
