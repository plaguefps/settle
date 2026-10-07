import { describe, expect } from "bun:test"
import { FlyRunner } from "@/frontend/game-animation/fly-runner"
import { test } from "../../alchemy-test"

describe("FlyRunner", () => {
	test("clear() resolves an in-flight spawnBatch promise", async () => {
		const runner = new FlyRunner()
		let spawned = false
		let removed = false

		const batchPromise = runner.spawnBatch(
			[
				{
					resource: "lumber",
					from: { x: 0, y: 0 },
					to: { x: 10, y: 10 },
				},
			],
			{
				onSpawn: () => {
					spawned = true
				},
				onRemove: () => {
					removed = true
				},
			},
		)

		expect(spawned).toBe(true)
		runner.clear()

		await batchPromise
		expect(removed).toBe(false)
	})
})
