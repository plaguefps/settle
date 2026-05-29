import type { PlacementScaleMap } from "@/components/board/board-layers"
import type { GamePublicState } from "@/game/protocol/messages"
import { useEffect, useRef } from "react"
import { collectPlacementKeys, placementPopScale } from "@/components/board/board-draw"

const PLACEMENT_ANIM_MS = 320

export function usePlacementPop(gameState: GamePublicState | null): () => PlacementScaleMap {
	const prevRef = useRef<{ roads: Set<number>; buildings: Set<string> } | null>(null)
	const animStartsRef = useRef<Map<string, number>>(new Map())

	useEffect(() => {
		if (!gameState) {
			prevRef.current = null
			return
		}
		const current = collectPlacementKeys(gameState)
		const prev = prevRef.current
		if (prev) {
			const now = performance.now()
			for (const edgeId of current.roads) {
				if (!prev.roads.has(edgeId)) animStartsRef.current.set(`road:${edgeId}`, now)
			}
			for (const key of current.buildings) {
				if (!prev.buildings.has(key)) animStartsRef.current.set(key, now)
			}
		}
		prevRef.current = current
	}, [gameState])

	return () => {
		const now = performance.now()
		const scales: PlacementScaleMap = new Map()
		for (const [key, start] of animStartsRef.current) {
			const elapsed = now - start
			if (elapsed >= PLACEMENT_ANIM_MS) {
				animStartsRef.current.delete(key)
				continue
			}
			scales.set(key, placementPopScale(elapsed, PLACEMENT_ANIM_MS))
		}
		return scales
	}
}
