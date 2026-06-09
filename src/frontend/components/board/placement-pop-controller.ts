import type { PlacementScaleMap } from "@/frontend/components/board/board-draw-types"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { collectPlacementKeys, roadPlacementKey } from "@/frontend/components/board/placement-keys"
import { placementPopScale } from "@/frontend/components/board/placement-pop-scale"

/** Placement anim ms. */
export const PLACEMENT_ANIM_MS = 320

const EMPTY_SCALES: PlacementScaleMap = new Map()
const EMPTY_KEYS = new Set<string>()

/** Placement pop snapshot. */
export type PlacementPopSnapshot = {
	placementScales: PlacementScaleMap
	animatingKeys: ReadonlySet<string>
}

/** Placement pop controller. */
export class PlacementPopController {
	private prev: { roads: Set<number>; buildings: Set<string> } | null = null
	private animStarts = new Map<string, number>()
	private snapshot: PlacementPopSnapshot = {
		placementScales: EMPTY_SCALES,
		animatingKeys: EMPTY_KEYS,
	}

	syncGameState(gameState: GamePublicState | null): void {
		if (!gameState) {
			this.prev = null
			this.animStarts.clear()
			this.rebuildSnapshot(performance.now())
			return
		}

		const current = collectPlacementKeys(gameState)
		const prev = this.prev
		if (prev) {
			const now = performance.now()
			for (const edgeId of current.roads) {
				if (!prev.roads.has(edgeId)) this.animStarts.set(roadPlacementKey(edgeId), now)
			}
			for (const key of current.buildings) {
				if (!prev.buildings.has(key)) this.animStarts.set(key, now)
			}
		}
		this.prev = current
		this.rebuildSnapshot(performance.now())
	}

	/** Advance animation clock; call once per render frame. */
	tick(now: number): void {
		if (this.animStarts.size === 0) return
		this.rebuildSnapshot(now)
	}

	hasActiveAnimations(): boolean {
		return this.animStarts.size > 0
	}

	getPlacementScales(): PlacementScaleMap {
		return this.snapshot.placementScales
	}

	getAnimatingKeys(): ReadonlySet<string> {
		return this.snapshot.animatingKeys
	}

	private rebuildSnapshot(now: number): void {
		const scales: PlacementScaleMap = new Map()
		const keys = new Set<string>()
		for (const [key, start] of this.animStarts) {
			const elapsed = now - start
			if (elapsed >= PLACEMENT_ANIM_MS) {
				this.animStarts.delete(key)
				continue
			}
			keys.add(key)
			scales.set(key, placementPopScale(elapsed, PLACEMENT_ANIM_MS))
		}
		this.snapshot = {
			placementScales: keys.size > 0 ? scales : EMPTY_SCALES,
			animatingKeys: keys.size > 0 ? keys : EMPTY_KEYS,
		}
	}
}
