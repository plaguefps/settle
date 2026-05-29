import type { PlacementScaleMap } from "@/components/board/board-layers"
import type { GamePublicState } from "@/game/protocol/messages"
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react"
import { collectPlacementKeys, placementPopScale } from "@/components/board/board-draw"

const PLACEMENT_ANIM_MS = 320

const EMPTY_SCALES: PlacementScaleMap = new Map()
const EMPTY_KEYS: ReadonlySet<string> = new Set()

type PlacementPopSnapshot = {
	scales: PlacementScaleMap
	animatingKeys: ReadonlySet<string>
}

function buildSnapshot(animStarts: Map<string, number>, now: number): PlacementPopSnapshot {
	const scales: PlacementScaleMap = new Map()
	const keys = new Set<string>()
	for (const [key, start] of animStarts) {
		const elapsed = now - start
		if (elapsed >= PLACEMENT_ANIM_MS) continue
		keys.add(key)
		scales.set(key, placementPopScale(elapsed, PLACEMENT_ANIM_MS))
	}
	return { scales, animatingKeys: keys }
}

export function usePlacementPop(gameState: GamePublicState | null): {
	placementScales: PlacementScaleMap
	animatingKeys: ReadonlySet<string>
} {
	const prevRef = useRef<{ roads: Set<number>; buildings: Set<string> } | null>(null)
	const animStartsRef = useRef(new Map<string, number>())
	const snapshotRef = useRef<PlacementPopSnapshot>({
		scales: EMPTY_SCALES,
		animatingKeys: EMPTY_KEYS,
	})
	const listenersRef = useRef(new Set<() => void>())

	const publish = useCallback(() => {
		for (const listener of listenersRef.current) listener()
	}, [])

	const refreshSnapshot = useCallback(() => {
		const next = buildSnapshot(animStartsRef.current, performance.now())
		for (const key of animStartsRef.current.keys()) {
			if (!next.animatingKeys.has(key)) animStartsRef.current.delete(key)
		}
		snapshotRef.current = next
		publish()
		return next.animatingKeys.size > 0
	}, [publish])

	useEffect(() => {
		if (!gameState) {
			prevRef.current = null
			animStartsRef.current.clear()
			refreshSnapshot()
			return
		}
		const current = collectPlacementKeys(gameState)
		const prev = prevRef.current
		if (prev) {
			const now = performance.now()
			let changed = false
			for (const edgeId of current.roads) {
				if (!prev.roads.has(edgeId)) {
					animStartsRef.current.set(`road:${edgeId}`, now)
					changed = true
				}
			}
			for (const key of current.buildings) {
				if (!prev.buildings.has(key)) {
					animStartsRef.current.set(key, now)
					changed = true
				}
			}
			if (changed) refreshSnapshot()
		}
		prevRef.current = current
	}, [gameState, refreshSnapshot])

	useEffect(() => {
		let frameId = 0
		const loop = () => {
			if (!refreshSnapshot()) return
			frameId = requestAnimationFrame(loop)
		}
		if (animStartsRef.current.size > 0) frameId = requestAnimationFrame(loop)
		return () => cancelAnimationFrame(frameId)
	}, [refreshSnapshot, gameState])

	const subscribe = useCallback((onStoreChange: () => void) => {
		listenersRef.current.add(onStoreChange)
		return () => listenersRef.current.delete(onStoreChange)
	}, [])

	const getScales = useCallback(() => snapshotRef.current.scales, [])
	const getAnimatingKeys = useCallback(() => snapshotRef.current.animatingKeys, [])

	const placementScales = useSyncExternalStore(subscribe, getScales, () => EMPTY_SCALES)
	const animatingKeys = useSyncExternalStore(subscribe, getAnimatingKeys, () => EMPTY_KEYS)

	return { placementScales, animatingKeys }
}
