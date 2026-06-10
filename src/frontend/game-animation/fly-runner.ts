import type { Resource } from "@/shared/game/types"
import {
	flyTotalDurationMs,
	RESOURCE_FLY_MS,
	type FlyingResource,
} from "@/frontend/game-animation/animation-state"

export type FlySpec = {
	resource: Resource
	from: { x: number; y: number }
	to: { x: number; y: number }
	startDelayMs?: number
	onComplete?: () => void
}

type FlyRunnerCallbacks = {
	onSpawn: (flies: FlyingResource[]) => void
	onRemove: (ids: ReadonlySet<string>) => void
}

/** Spawns flying resource sprites with cancellable generation tokens. */
export class FlyRunner {
	private generation = 0
	private timers = new Set<ReturnType<typeof setTimeout>>()
	private flyId = 0
	private activeBatchFinish: (() => void) | null = null

	clear(): void {
		this.generation++
		for (const timer of this.timers) clearTimeout(timer)
		this.timers.clear()
		this.activeBatchFinish?.()
		this.activeBatchFinish = null
	}

	spawnBatch(specs: FlySpec[], callbacks: FlyRunnerCallbacks): Promise<void> {
		if (specs.length === 0) return Promise.resolve()
		const gen = this.generation
		const startedAt = performance.now()
		const batch: FlyingResource[] = specs.map(spec => ({
			id: `fly-${this.flyId++}`,
			resource: spec.resource,
			fromX: spec.from.x,
			fromY: spec.from.y,
			toX: spec.to.x,
			toY: spec.to.y,
			startedAt,
			startDelayMs: spec.startDelayMs,
			durationMs: RESOURCE_FLY_MS,
			onComplete: spec.onComplete,
		}))
		const idSet = new Set(batch.map(f => f.id))
		const totalMs = Math.max(...batch.map(flyTotalDurationMs))

		callbacks.onSpawn(batch)

		return new Promise(resolve => {
			let settled = false
			const finish = () => {
				if (settled) return
				settled = true
				if (this.activeBatchFinish === finish) this.activeBatchFinish = null
				resolve()
			}
			this.activeBatchFinish = finish

			for (const fly of batch) {
				if (!fly.onComplete) continue
				const timer = setTimeout(() => {
					if (gen !== this.generation) return
					fly.onComplete?.()
				}, flyTotalDurationMs(fly))
				this.timers.add(timer)
			}
			const timer = setTimeout(() => {
				this.timers.delete(timer)
				if (gen !== this.generation) {
					finish()
					return
				}
				callbacks.onRemove(idSet)
				finish()
			}, totalMs)
			this.timers.add(timer)
		})
	}
}
