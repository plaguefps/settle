import type { AnimationId, BoardAnimations, BoardAnimationFinished } from "./board-renderer"
import type { makeBoardScene } from "./board-scene"
import type { HexId } from "@settle/game-model"
import { Array, MutableHashMap, MutableHashSet, Number as Num, Option } from "effect"
import { Graphics } from "pixi.js"

interface FrameHost {
	readonly now: () => number
	readonly request: (callback: () => void) => number
	readonly cancel: (id: number) => void
	readonly reduced: () => boolean
}

interface AnimationHost {
	readonly scene: ReturnType<typeof makeBoardScene>
	readonly frames: FrameHost
	readonly render: () => void
	readonly finished: (event: BoardAnimationFinished) => void
	readonly failed: (cause: unknown) => void
}

export const makeBoardAnimations = ({ scene, frames, render, finished, failed }: AnimationHost) => {
	const active = MutableHashMap.empty<
		AnimationId,
		{
			readonly started: number
			readonly overlays: { readonly hex: HexId; readonly node: Graphics }[]
		}
	>()

	const settled = MutableHashSet.empty<AnimationId>()
	let generation = Option.none<number>()
	let frame = Option.none<number>()

	const cancelFrame = () => {
		if (Option.isSome(frame)) frames.cancel(frame.value)
		frame = Option.none()
	}

	const remove = (id: AnimationId) => {
		const item = MutableHashMap.get(active, id)

		if (Option.isSome(item)) for (const overlay of item.value.overlays) overlay.node.destroy()
		MutableHashMap.remove(active, id)
	}

	const settle = (id: AnimationId) => {
		remove(id)
		MutableHashSet.add(settled, id)

		if (Option.isSome(generation)) finished({ generation: generation.value, id })
	}

	const destroy = () => {
		cancelFrame()

		for (const [id] of active) remove(id)
		MutableHashSet.clear(settled)
	}

	const advance = () => {
		for (const [id, item] of active) {
			const progress = Num.clamp((frames.now() - item.started) / 900, { minimum: 0, maximum: 1 })
			let targets = 0

			for (const overlay of item.overlays) {
				const tile = MutableHashMap.get(scene.tiles, overlay.hex)

				if (Option.isSome(tile)) {
					targets++
					overlay.node.position.copyFrom(tile.value.node.position)
					overlay.node.alpha = 0.65 * Math.sin(Math.PI * progress)
				} else overlay.node.visible = false
			}

			if (progress >= 1 || frames.reduced() || targets === 0) settle(id)
		}
	}

	const schedule = () => {
		if (Option.isNone(frame) && MutableHashMap.size(active) > 0)
			frame = Option.some(frames.request(tick))
	}

	const tick = () => {
		frame = Option.none()

		try {
			advance()
			render()
			schedule()
		} catch (cause) {
			destroy()
			failed(cause)
		}
	}

	const present = (batch: BoardAnimations) => {
		if (Option.isNone(generation) || generation.value !== batch.generation) {
			destroy()
			generation = Option.some(batch.generation)
		}

		const retained = MutableHashSet.fromIterable(Array.map(batch.requests, request => request.id))

		for (const [id] of active) if (!MutableHashSet.has(retained, id)) remove(id)

		for (const id of settled)
			if (!MutableHashSet.has(retained, id)) MutableHashSet.remove(settled, id)

		for (const request of batch.requests) {
			if (MutableHashMap.has(active, request.id) || MutableHashSet.has(settled, request.id))
				continue
			const overlays: { readonly hex: HexId; readonly node: Graphics }[] = []

			for (const hex of MutableHashSet.fromIterable(request.hexes)) {
				if (!MutableHashMap.has(scene.tiles, hex)) continue
				const node = scene.effects.addChild(new Graphics())
				node
					.poly([0, -58, 50.23, -29, 50.23, 29, 0, 58, -50.23, 29, -50.23, -29], true)
					.fill("#ffe993")
					.stroke({ color: "#fff4cb", width: 4 })
				node.alpha = 0
				overlays.push({ hex, node })
			}

			MutableHashMap.set(active, request.id, { started: frames.now(), overlays })
		}

		advance()

		if (MutableHashMap.size(active) === 0) cancelFrame()
		else schedule()
	}

	const motionChanged = () => {
		try {
			advance()

			if (MutableHashMap.size(active) === 0) cancelFrame()
			render()
		} catch (cause) {
			destroy()
			failed(cause)
		}
	}

	return { present, destroy, motionChanged }
}
