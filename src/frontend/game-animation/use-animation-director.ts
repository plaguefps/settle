import type { BoardViewState } from "@/frontend/components/board/board-view-state"
import type { ReadonlyBoardSnapshot } from "@/shared/game/protocol/state/board"
import type { GameLogEntry } from "@/shared/game/protocol/state/log"
import type { Resource, ResourceHand } from "@/shared/game/types"
import type { UserId } from "@/shared/types/ids"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { BOARD_CONTENT_BOUNDS } from "@/frontend/components/board/board-bounds"
import { useAnchorRegistry } from "@/frontend/game-animation/anchor-registry"
import { dispatchAnimationLogEntries } from "@/frontend/game-animation/animation-log-dispatcher"
import { AnimationQueue } from "@/frontend/game-animation/animation-queue"
import {
	ROLL_HIGHLIGHT_MS,
	type FlyingResource,
	type HexHighlight,
} from "@/frontend/game-animation/animation-state"
import { anchorElementToBitmap, hexIdToBitmap } from "@/frontend/game-animation/board-projection"
import {
	commitIncoming,
	createDisplayHand,
	deferIncoming,
	isDisplayHandOutOfSync,
	settlePendingWithServer,
	syncDisplayHand,
	type DisplayHandState,
} from "@/frontend/game-animation/display-state"
import { FlyRunner, type FlySpec } from "@/frontend/game-animation/fly-runner"
import { useOnChange } from "@/frontend/hooks/use-on-change"
import { computeActionLogDelta } from "@/frontend/lib/action-log-delta"

type UseAnimationDirectorInput = {
	actionLog: readonly GameLogEntry[]
	board: ReadonlyBoardSnapshot | null
	privateHand: ResourceHand | null
	viewerUserId: UserId | null
}

/** Drives board/UI animations from raw action log entries. */
export function useAnimationDirector({
	actionLog,
	board,
	privateHand,
	viewerUserId,
}: UseAnimationDirectorInput) {
	const anchorRegistry = useAnchorRegistry()
	const queueRef = useRef(new AnimationQueue())
	const flyRunnerRef = useRef(new FlyRunner())
	const lastIndexRef = useRef(0)
	const privateHandRef = useRef(privateHand)
	const boardViewportRef = useRef<HTMLElement | null>(null)
	const boardViewRef = useRef<BoardViewState>({ panX: 0, panY: 0, zoom: 1 })
	const viewportSizeRef = useRef({ width: 0, height: 0 })

	const [hexHighlights, setHexHighlights] = useState<HexHighlight[]>([])
	const [flyingResources, setFlyingResources] = useState<FlyingResource[]>([])
	const [deferralState, setDeferralState] = useState<DisplayHandState | null>(null)
	const [queueIdle, setQueueIdle] = useState(true)

	useEffect(() => {
		privateHandRef.current = privateHand
	}, [privateHand])

	useOnChange(privateHand, (_prev, next) => {
		if (!next) setDeferralState(null)
	})

	const enqueueAnimation = useCallback((task: () => Promise<void>) => {
		setQueueIdle(false)
		queueRef.current.enqueue(task)
	}, [])

	useEffect(() => queueRef.current.onIdle(() => setQueueIdle(true)), [])

	const animationsIdle = flyingResources.length === 0 && queueIdle

	useOnChange(animationsIdle, (wasIdle, isIdle) => {
		if (wasIdle || !isIdle || !privateHand) return
		const base = deferralState ?? createDisplayHand(privateHand)
		if (isDisplayHandOutOfSync(syncDisplayHand(base, privateHand), privateHand)) {
			setDeferralState(null)
		}
	})

	const displayHand = useMemo((): DisplayHandState | null => {
		if (!privateHand) return null
		const base = deferralState ?? createDisplayHand(privateHand)
		const synced = syncDisplayHand(base, privateHand)
		if (animationsIdle && isDisplayHandOutOfSync(synced, privateHand)) {
			return settlePendingWithServer(privateHand)
		}
		return synced
	}, [privateHand, deferralState, animationsIdle])

	const setBoardViewport = useCallback((el: HTMLElement | null) => {
		boardViewportRef.current = el
	}, [])

	const setBoardView = useCallback((view: BoardViewState) => {
		boardViewRef.current = view
	}, [])

	const setViewportSize = useCallback((size: { width: number; height: number }) => {
		viewportSizeRef.current = size
	}, [])

	const clearAnimations = useCallback(() => {
		queueRef.current.clear()
		flyRunnerRef.current.clear()
		setQueueIdle(true)
		setHexHighlights([])
		setFlyingResources([])
		setDeferralState(null)
	}, [])

	const tryResolveAnchorBitmap = useCallback(
		(anchorId: string): { x: number; y: number } | null => {
			const viewport = boardViewportRef.current
			if (!viewport) return null
			const el = anchorRegistry.getAnchor(anchorId)
			if (!el) return null
			return anchorElementToBitmap(
				el,
				viewport,
				viewportSizeRef.current.width,
				viewportSizeRef.current.height,
				boardViewRef.current,
			)
		},
		[anchorRegistry],
	)

	const resolveAnchorBitmap = useCallback(
		(anchorId: string, fallbackHexId?: number) => {
			const resolved = tryResolveAnchorBitmap(anchorId)
			if (resolved) return resolved
			const viewport = boardViewportRef.current
			if (!viewport) {
				if (fallbackHexId !== undefined) return hexIdToBitmap(fallbackHexId)
				return { x: 0, y: 0 }
			}
			if (fallbackHexId !== undefined) return hexIdToBitmap(fallbackHexId)
			return { x: BOARD_CONTENT_BOUNDS.centerX, y: BOARD_CONTENT_BOUNDS.centerY }
		},
		[tryResolveAnchorBitmap],
	)

	const resolveProductionFlyTarget = useCallback(
		(userId: UserId, resource: Resource) => {
			const playerId = anchorRegistry.playerAnchorId(userId)
			const resourceCountId = anchorRegistry.playerResourceCountAnchorId(userId)
			if (viewerUserId === userId) {
				return (
					tryResolveAnchorBitmap(anchorRegistry.resourceSlotAnchorId(userId, resource)) ??
					tryResolveAnchorBitmap(resourceCountId) ??
					tryResolveAnchorBitmap(playerId)
				)
			}
			return tryResolveAnchorBitmap(resourceCountId) ?? tryResolveAnchorBitmap(playerId)
		},
		[anchorRegistry, tryResolveAnchorBitmap, viewerUserId],
	)

	const flyCallbacks = useCallback(
		() => ({
			onSpawn: (flies: FlyingResource[]) => setFlyingResources(prev => [...prev, ...flies]),
			onRemove: (ids: ReadonlySet<string>) =>
				setFlyingResources(prev => prev.filter(f => !ids.has(f.id))),
		}),
		[],
	)

	const spawnFlyBatch = useCallback(
		(specs: FlySpec[]): Promise<void> => {
			return flyRunnerRef.current.spawnBatch(specs, flyCallbacks())
		},
		[flyCallbacks],
	)

	const highlightHexes = useCallback(
		(hexIds: number[]) => {
			const now = performance.now()
			const highlights: HexHighlight[] = hexIds.map(hexId => ({
				hexId,
				startedAt: now,
				durationMs: ROLL_HIGHLIGHT_MS,
			}))
			setHexHighlights(highlights)
			enqueueAnimation(
				() =>
					new Promise(resolve => {
						setTimeout(() => {
							setHexHighlights([])
							resolve()
						}, ROLL_HIGHLIGHT_MS)
					}),
			)
		},
		[enqueueAnimation],
	)

	useLayoutEffect(() => {
		const { delta, nextIndex, logShrunk } = computeActionLogDelta(actionLog, lastIndexRef.current)
		if (logShrunk) {
			clearAnimations()
		}
		lastIndexRef.current = nextIndex

		if (!delta.skipCatchUp && delta.newEntries.length > 0) {
			dispatchAnimationLogEntries(delta.newEntries, {
				board,
				viewerUserId,
				anchorRegistry,
				resolveAnchorBitmap,
				resolveProductionFlyTarget,
				enqueue: enqueueAnimation,
				spawnFlyBatch,
				highlightHexes,
				deferViewerProduction: amounts => {
					const hand = privateHandRef.current
					if (!hand) return
					setDeferralState(prev => {
						const base = prev ?? createDisplayHand(hand)
						return deferIncoming(base, hand, amounts)
					})
				},
				commitViewerResource: resource => {
					const hand = privateHandRef.current
					if (!hand) return
					setDeferralState(prev => (prev ? commitIncoming(prev, hand, resource, 1) : prev))
				},
			})
		} else if (delta.skipCatchUp) {
			clearAnimations()
		}
	}, [
		actionLog,
		board,
		viewerUserId,
		anchorRegistry,
		resolveAnchorBitmap,
		resolveProductionFlyTarget,
		enqueueAnimation,
		spawnFlyBatch,
		highlightHexes,
		clearAnimations,
	])

	return {
		hexHighlights,
		flyingResources,
		displayHand,
		setBoardViewport,
		setBoardView,
		setViewportSize,
	}
}
