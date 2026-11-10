import { createBaseBoard } from "@settle/game-model"
import { Array, Deferred, Effect, Fiber, MutableHashMap, Option } from "effect"
import { Texture } from "pixi.js"
import { describe, expect, it } from "vite-plus/test"
import { makeBoardScene } from "./board-scene"
import { acquireInitialized } from "./pixi-board"

const board = await Effect.runPromise(createBaseBoard({ seed: 2025 }))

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
	})

describe("retained board scene", () => {
	it("retains cloned artwork and changes only affected nodes", () => {
		const scene = makeScene()
		scene.present(board, false)
		const hex = Array.getUnsafe(board.hexes, 0)
		const tile = Option.getOrThrow(MutableHashMap.get(scene.tiles, hex.id))
		const number = Array.head(tile.numbers.children)
		const port = Array.getUnsafe(board.ports, 0)
		const portNode = Option.getOrThrow(MutableHashMap.get(scene.ports, port.id)).node
		const artwork = Array.head(portNode.children)
		const robber = scene.robber
		const topology = Array.getUnsafe(scene.root.children, 3).children[0]
		scene.present(structuredClone(board), true)
		expect(Option.getOrThrow(MutableHashMap.get(scene.tiles, hex.id))).toBe(tile)
		expect(Array.head(tile.numbers.children)).toEqual(number)
		expect(Array.head(portNode.children)).toEqual(artwork)
		expect(Array.getUnsafe(scene.root.children, 3).children[0]).toBe(topology)

		const next = {
			...board,
			robber: hex.id,
			ports: board.ports.slice(1),
			hexes: Array.map(board.hexes, item =>
				item.id === hex.id ? { ...item, face: { terrain: "desert" as const } } : item,
			),
		}

		scene.present(next, true)
		expect(scene.robber).toBe(robber)
		expect(robber.position.x).toBe(tile.node.position.x)
		expect(tile.numbers.children).toHaveLength(0)
		expect(portNode.destroyed).toBe(true)
		scene.present({ ...next, hexes: next.hexes.slice(1) }, false)
		expect(tile.node.destroyed).toBe(true)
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
