import type { BoardViewState } from "@/frontend/components/board/board-view-state"
import type { ReadonlyBoardSnapshot } from "@/shared/game/protocol/state/board"
import type { GameLogEntry } from "@/shared/game/protocol/state/log"
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { BOARD_CONTENT_BOUNDS } from "@/frontend/components/board/board-bounds"
import { useAnchorRegistry } from "@/frontend/game-animation/anchor-registry"
import { AnimationQueue } from "@/frontend/game-animation/animation-queue"
import {
	flyTotalDurationMs,
	PRODUCTION_STAGGER_MS,
	productionSpawnOffset,
	RESOURCE_FLY_MS,
	ROLL_HIGHLIGHT_MS,
	STAGGER_MS,
	type FlyingResource,
	type HexHighlight,
} from "@/frontend/game-animation/animation-state"
import { anchorElementToBitmap, hexIdToBitmap } from "@/frontend/game-animation/board-projection"
import {
	commitIncoming,
	createDisplayHand,
	deferIncoming,
	syncDisplayHand,
	type DisplayHandState,
} from "@/frontend/game-animation/display-state"
import { RESOURCES, type Resource, type ResourceHand } from "@/shared/game/types"

const CATCH_UP_THRESHOLD = 6
const delay = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

type UseAnimationDirectorInput = {
	actionLog: readonly GameLogEntry[]
	board: ReadonlyBoardSnapshot | null
	privateHand: ResourceHand | null
	viewerUserId: string | null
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
	const lastIndexRef = useRef(0)
	const flyIdRef = useRef(0)
	const privateHandRef = useRef(privateHand)
	privateHandRef.current = privateHand

	const [hexHighlights, setHexHighlights] = useState<HexHighlight[]>([])
	const [flyingResources, setFlyingResources] = useState<FlyingResource[]>([])
	const [displayHand, setDisplayHand] = useState<DisplayHandState | null>(null)

	const boardViewportRef = useRef<HTMLElement | null>(null)
	const boardViewRef = useRef<BoardViewState>({ panX: 0, panY: 0, zoom: 1 })
	const viewportSizeRef = useRef({ width: 0, height: 0 })

	const setBoardViewport = useCallback((el: HTMLElement | null) => {
		boardViewportRef.current = el
	}, [])

	const setBoardView = useCallback((view: BoardViewState) => {
		boardViewRef.current = view
	}, [])

	const setViewportSize = useCallback((size: { width: number; height: number }) => {
		viewportSizeRef.current = size
	}, [])

	useEffect(() => {
		if (!privateHand) {
			setDisplayHand(null)
			return
		}
		setDisplayHand(prev => {
			if (!prev) return createDisplayHand(privateHand)
			return syncDisplayHand(prev, privateHand)
		})
	}, [privateHand])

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
		(userId: string, resource: Resource) => {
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

	type FlySpec = {
		resource: Resource
		from: { x: number; y: number }
		to: { x: number; y: number }
		startDelayMs?: number
		onComplete?: () => void
	}

	const spawnFlyBatch = useCallback((specs: FlySpec[]): Promise<void> => {
		if (specs.length === 0) return Promise.resolve()
		const startedAt = performance.now()
		const batch: FlyingResource[] = specs.map(spec => {
			const id = `fly-${flyIdRef.current++}`
			return {
				id,
				resource: spec.resource,
				fromX: spec.from.x,
				fromY: spec.from.y,
				toX: spec.to.x,
				toY: spec.to.y,
				startedAt,
				startDelayMs: spec.startDelayMs,
				durationMs: RESOURCE_FLY_MS,
				onComplete: spec.onComplete,
			}
		})
		const idSet = new Set(batch.map(f => f.id))
		const totalMs = Math.max(...batch.map(flyTotalDurationMs))
		setFlyingResources(prev => [...prev, ...batch])
		return new Promise(resolve => {
			for (const fly of batch) {
				if (!fly.onComplete) continue
				setTimeout(fly.onComplete, flyTotalDurationMs(fly))
			}
			setTimeout(() => {
				setFlyingResources(prev => prev.filter(f => !idSet.has(f.id)))
				resolve()
			}, totalMs)
		})
	}, [])

	const spawnFly = useCallback(
		(resource: Resource, from: FlySpec["from"], to: FlySpec["to"]): Promise<void> => {
			return spawnFlyBatch([{ resource, from, to }])
		},
		[spawnFlyBatch],
	)

	const highlightHexes = useCallback((hexIds: number[]) => {
		const now = performance.now()
		const highlights: HexHighlight[] = hexIds.map(hexId => ({
			hexId,
			startedAt: now,
			durationMs: ROLL_HIGHLIGHT_MS,
		}))
		setHexHighlights(highlights)
		queueRef.current.enqueue(
			() =>
				new Promise(resolve => {
					setTimeout(() => {
						setHexHighlights([])
						resolve()
					}, ROLL_HIGHLIGHT_MS)
				}),
		)
	}, [])

	const flyProductionBatch = useCallback(
		(
			entries: ReadonlyArray<{
				hexId: number
				grants: readonly { userId: string; resource: Resource; amount: number }[]
			}>,
		) => {
			const viewerDefer: Partial<ResourceHand> = {}

			for (const { grants } of entries) {
				for (const grant of grants) {
					if (viewerUserId === grant.userId) {
						viewerDefer[grant.resource] = (viewerDefer[grant.resource] ?? 0) + grant.amount
					}
				}
			}

			if (Object.values(viewerDefer).some(c => (c ?? 0) > 0)) {
				setDisplayHand(prev => (prev ? deferIncoming(prev, viewerDefer) : prev))
			}

			queueRef.current.enqueue(async () => {
				const specs: FlySpec[] = []
				let staggerIndex = 0

				for (const { hexId, grants } of entries) {
					const baseFrom = hexIdToBitmap(hexId)
					for (const grant of grants) {
						const to =
							resolveProductionFlyTarget(grant.userId, grant.resource) ??
							resolveAnchorBitmap(anchorRegistry.playerAnchorId(grant.userId))
						for (let i = 0; i < grant.amount; i++) {
							const offset = productionSpawnOffset(i, grant.amount)
							specs.push({
								resource: grant.resource,
								from: { x: baseFrom.x + offset.x, y: baseFrom.y + offset.y },
								to,
								startDelayMs: staggerIndex * PRODUCTION_STAGGER_MS,
								onComplete:
									viewerUserId === grant.userId
										? () => {
												setDisplayHand(prev =>
													prev ? commitIncoming(prev, grant.resource, 1) : prev,
												)
											}
										: undefined,
							})
							staggerIndex++
						}
					}
				}

				if (specs.length === 0) return
				await spawnFlyBatch(specs)
			})
		},
		[spawnFlyBatch, resolveProductionFlyTarget, resolveAnchorBitmap, anchorRegistry, viewerUserId],
	)

	const flyBetweenPlayers = useCallback(
		(fromUserId: string, toUserId: string, resources: Partial<ResourceHand>) => {
			for (const r of RESOURCES) {
				const count = resources[r] ?? 0
				for (let i = 0; i < count; i++) {
					const from = resolveAnchorBitmap(anchorRegistry.resourceSlotAnchorId(fromUserId, r))
					const to = resolveAnchorBitmap(anchorRegistry.resourceSlotAnchorId(toUserId, r))
					queueRef.current.enqueue(async () => {
						if (i > 0) await delay(STAGGER_MS)
						await spawnFly(r, from, to)
					})
				}
			}
		},
		[spawnFly, anchorRegistry, resolveAnchorBitmap],
	)

	const processEntry = useCallback(
		(entry: GameLogEntry) => {
			if (entry.kind === "rolled" && board) {
				const total = entry.dice[0] + entry.dice[1]
				if (total !== 7) {
					const hexIds = board.hexes
						.map((h, id) => (h.number === total ? id : -1))
						.filter(id => id >= 0)
					highlightHexes(hexIds)
				}
				return
			}

			if (entry.kind === "accepted_trade") {
				flyBetweenPlayers(entry.fromUserId, entry.toUserId, entry.gave)
				flyBetweenPlayers(entry.toUserId, entry.fromUserId, entry.took)
				return
			}

			if (entry.kind === "stole" && entry.resource && entry.victimId) {
				const from = resolveAnchorBitmap(anchorRegistry.playerAnchorId(entry.victimId))
				const to = resolveAnchorBitmap(anchorRegistry.playerAnchorId(entry.thiefId))
				const amount = entry.amount ?? 1
				for (let i = 0; i < amount; i++) {
					queueRef.current.enqueue(async () => {
						if (i > 0) await delay(STAGGER_MS)
						await spawnFly(entry.resource!, from, to)
					})
				}
				return
			}
		},
		[board, highlightHexes, flyBetweenPlayers, resolveAnchorBitmap, anchorRegistry, spawnFly],
	)

	useLayoutEffect(() => {
		if (actionLog.length < lastIndexRef.current) {
			lastIndexRef.current = 0
			queueRef.current.clear()
			setHexHighlights([])
			setFlyingResources([])
			const hand = privateHandRef.current
			if (hand) setDisplayHand(createDisplayHand(hand))
		}

		const newEntries = actionLog.slice(lastIndexRef.current)
		const skipAnimations = newEntries.length >= CATCH_UP_THRESHOLD

		if (!skipAnimations) {
			for (let i = 0; i < newEntries.length; i++) {
				const entry = newEntries[i]!
				if (entry.kind === "hex_produced") {
					const batch = [entry]
					while (i + 1 < newEntries.length && newEntries[i + 1]?.kind === "hex_produced") {
						i++
						batch.push(newEntries[i] as (typeof batch)[number])
					}
					flyProductionBatch(batch)
					continue
				}
				processEntry(entry)
			}
		} else {
			queueRef.current.clear()
			setHexHighlights([])
			setFlyingResources([])
			const hand = privateHandRef.current
			if (hand) setDisplayHand(createDisplayHand(hand))
		}

		lastIndexRef.current = actionLog.length
	}, [actionLog, processEntry, flyProductionBatch])

	return {
		hexHighlights,
		flyingResources,
		displayHand,
		setBoardViewport,
		setBoardView,
		setViewportSize,
	}
}
