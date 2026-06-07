import type { GameAnimationEvent } from "@/frontend/components/board/pixi/types"
import { describe, expect, it } from "bun:test"
import { AnimationQueue } from "@/frontend/components/board/pixi/animation-queue"

const turnEvent = (id: string): GameAnimationEvent => ({ type: "turnChanged", playerId: id })

describe("animation-queue", () => {
	it("plays events in order", async () => {
		const order: string[] = []
		const queue = new AnimationQueue(async event => {
			if (event.type === "turnChanged") order.push(event.playerId)
			await new Promise(r => setTimeout(r, 5))
		})

		queue.enqueue(turnEvent("a"))
		queue.enqueue(turnEvent("b"))
		queue.enqueue(turnEvent("c"))

		await new Promise(r => setTimeout(r, 80))
		expect(order).toEqual(["a", "b", "c"])
	})

	it("clears pending without cancelling current", async () => {
		const order: string[] = []
		const queue = new AnimationQueue(async event => {
			if (event.type === "turnChanged") order.push(event.playerId)
			await new Promise(r => setTimeout(r, 30))
		})

		queue.enqueue(turnEvent("first"))
		queue.enqueue(turnEvent("dropped"))
		queue.clearPending()
		queue.enqueue(turnEvent("second"))

		await new Promise(r => setTimeout(r, 120))
		expect(order).toEqual(["first", "second"])
	})

	it("cancelAll stops subsequent playback", async () => {
		const order: string[] = []
		const queue = new AnimationQueue(async event => {
			if (event.type === "turnChanged") order.push(event.playerId)
			await new Promise(r => setTimeout(r, 10))
		})

		queue.enqueueMany([turnEvent("a"), turnEvent("b"), turnEvent("c")])
		await new Promise(r => setTimeout(r, 15))
		queue.cancelAll()
		await new Promise(r => setTimeout(r, 50))
		expect(order.length).toBeLessThanOrEqual(2)
	})
})
