import { createSetup, projectSetup } from "@settle/game-engine"
import { HexId, createBaseBoard } from "@settle/game-model"
import { Array, Effect, MutableHashMap } from "effect"
import { Texture } from "pixi.js"
import { describe, expect, it } from "vite-plus/test"
import { makeBoardAnimations } from "./board-animation"
import { AnimationId, type BoardAnimation, type BoardAnimationFinished } from "./board-renderer"
import { makeBoardScene } from "./board-scene"
import { setupPieces } from "./session-view"

const board = await Effect.runPromise(createBaseBoard({ seed: 2025 }))

const hex = Array.getUnsafe(board.hexes, 0).id

const request = (id: string): BoardAnimation => ({
	id: AnimationId.make(id),
	kind: "HighlightTiles",
	hexes: [hex],
})

const setup = () => {
	const scene = makeBoardScene({
		tileTextures: {
			forest: Texture.WHITE,
			pasture: Texture.WHITE,
			fields: Texture.WHITE,
			hills: Texture.WHITE,
			mountains: Texture.WHITE,
			desert: Texture.WHITE,
		},
		robberTexture: Texture.WHITE,
		pieceTextures: {
			red: { road: Texture.WHITE, settlement: Texture.WHITE, city: Texture.WHITE },
			blue: { road: Texture.WHITE, settlement: Texture.WHITE, city: Texture.WHITE },
			orange: { road: Texture.WHITE, settlement: Texture.WHITE, city: Texture.WHITE },
			white: { road: Texture.WHITE, settlement: Texture.WHITE, city: Texture.WHITE },
		},
		attempted: () => {},
	})

	scene.present(
		board,
		false,
		setupPieces({
			setup: projectSetup(createSetup({ board, seatCount: 3, generation: 0 })),
			robber: board.robber,
		}),
	)
	const callbacks = MutableHashMap.empty<number, () => void>()
	const finished: BoardAnimationFinished[] = []
	const errors: unknown[] = []
	let time = 0
	let serial = 0
	let reduced = false
	let fail = false
	let renders = 0

	const animations = makeBoardAnimations({
		scene,
		frames: {
			now: () => time,
			reduced: () => reduced,
			request: callback => {
				const id = ++serial
				MutableHashMap.set(callbacks, id, callback)

				return id
			},
			cancel: id => {
				MutableHashMap.remove(callbacks, id)
			},
		},
		render: () => {
			// Deliberately crash the renderer to verify failure handling.
			if (fail) throw new Error("render")
			renders++
		},
		finished: event => {
			finished.push(event)
		},
		failed: cause => {
			errors.push(cause)
		},
	})

	const step = (now: number) => {
		time = now
		const pending = Array.fromIterable(callbacks)
		MutableHashMap.clear(callbacks)

		for (const [, callback] of pending) callback()
	}

	return {
		scene,
		animations,
		callbacks,
		finished,
		errors,
		step,
		reduce: () => {
			reduced = true
			animations.motionChanged()
		},
		fail: () => {
			fail = true
		},
		renders: () => renders,
	}
}

describe("retained highlights", () => {
	it("draws independent overlapping occurrences and deduplicates active and settled requests", () => {
		const h = setup()
		const requests = [request("a"), request("b")]
		h.animations.present({ generation: 0, requests })
		const overlays = [...h.scene.effects.children]
		h.step(450)
		expect(overlays[0]?.alpha).toBeCloseTo(0.65)
		expect(h.scene.effects.children).toHaveLength(2)
		h.animations.present({ generation: 0, requests })
		expect(h.scene.effects.children).toEqual(overlays)
		expect(MutableHashMap.size(h.callbacks)).toBe(1)
		h.step(10000)

		expect(h.finished).toEqual(Array.map(requests, item => ({ generation: 0, id: item.id })))
		expect(h.scene.effects.children).toHaveLength(0)
		expect(MutableHashMap.size(h.callbacks)).toBe(0)
		h.animations.present({ generation: 0, requests })
		expect(h.finished).toHaveLength(2)
		h.animations.present({ generation: 0, requests: [] })
		h.animations.present({ generation: 0, requests: [request("a")] })
		expect(h.scene.effects.children).toHaveLength(1)
		h.animations.destroy()
		expect(MutableHashMap.size(h.callbacks)).toBe(0)
		h.scene.root.destroy({ children: true })
	})
	it("cancels withdrawn requests and replaces generation even for identical boards", () => {
		const h = setup()
		h.animations.present({ generation: 0, requests: [request("a")] })
		const old = Array.getUnsafe(h.scene.effects.children, 0)
		h.animations.present({ generation: 1, requests: [request("a")] })
		expect(old.destroyed).toBe(true)
		expect(h.finished).toEqual([])
		h.animations.present({ generation: 1, requests: [] })
		expect(h.finished).toEqual([])
		expect(MutableHashMap.size(h.callbacks)).toBe(0)
		h.animations.present({ generation: 2, requests: [request("a")] })
		h.step(900)
		expect(h.finished).toEqual([{ generation: 2, id: request("a").id }])
		h.animations.destroy()
		h.scene.root.destroy({ children: true })
	})
	it("settles no targets, removed targets and reduced motion without frames left behind", () => {
		const h = setup()
		h.animations.present({
			generation: 0,
			requests: [{ ...request("empty"), hexes: [HexId.make("missing")] }, request("removed")],
		})
		h.scene.present(
			{ ...board, hexes: board.hexes.slice(1) },
			false,
			setupPieces({
				setup: projectSetup(createSetup({ board, seatCount: 3, generation: 0 })),
				robber: board.robber,
			}),
		)
		h.step(100)
		expect(h.finished).toHaveLength(2)
		h.scene.present(
			board,
			false,
			setupPieces({
				setup: projectSetup(createSetup({ board, seatCount: 3, generation: 0 })),
				robber: board.robber,
			}),
		)
		h.animations.present({ generation: 0, requests: [request("motion")] })
		h.reduce()
		expect(h.finished).toHaveLength(3)
		h.animations.present({ generation: 0, requests: [request("already-reduced")] })
		expect(h.finished).toHaveLength(4)
		expect(MutableHashMap.size(h.callbacks)).toBe(0)
		h.animations.destroy()
		h.scene.root.destroy({ children: true })
	})
	it("routes frame failures and cleans its graphics and frame", () => {
		const h = setup()
		h.animations.present({ generation: 0, requests: [request("a")] })
		h.fail()
		h.step(100)
		expect(h.errors).toHaveLength(1)
		expect(h.scene.effects.children).toHaveLength(0)
		expect(MutableHashMap.size(h.callbacks)).toBe(0)
		expect(h.finished).toEqual([])
		h.animations.destroy()
		h.scene.root.destroy({ children: true })
	})
})
