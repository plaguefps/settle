import type { BoardViewState } from "@/frontend/components/board/board-view-state"
import type { ReadonlyBoardSnapshot } from "@/shared/game/protocol/state/board"
import type { GameLogEntry } from "@/shared/game/protocol/state/log"
import { useCallback, useEffect, useRef, useState } from "react"
import { useAnchorRegistry } from "@/frontend/game-animation/anchor-registry"
import { AnimationQueue } from "@/frontend/game-animation/animation-queue"
import {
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

	const resolveAnchorBitmap = useCallback(
		(anchorId: string, fallbackHexId?: number) => {
			const viewport = boardViewportRef.current
			if (!viewport) {
				if (fallbackHexId !== undefined) return hexIdToBitmap(fallbackHexId)
				return { x: 0, y: 0 }
			}
			const el = anchorRegistry.getAnchor(anchorId)
			if (el) {
				return anchorElementToBitmap(
					el,
					viewport,
					viewportSizeRef.current.width,
					viewportSizeRef.current.height,
					boardViewRef.current,
				)
			}
			if (fallbackHexId !== undefined) return hexIdToBitmap(fallbackHexId)
			return { x: viewportSizeRef.current.width / 2, y: viewportSizeRef.current.height / 2 }
		},
		[anchorRegistry],
	)

	const spawnFly = useCallback(
		(
			resource: Resource,
			from: { x: number; y: number },
			to: { x: number; y: number },
			onComplete?: () => void,
		): Promise<void> => {
			const id = `fly-${flyIdRef.current++}`
			const fly: FlyingResource = {
				id,
				resource,
				fromX: from.x,
				fromY: from.y,
				toX: to.x,
				toY: to.y,
				startedAt: performance.now(),
				durationMs: RESOURCE_FLY_MS,
				onComplete,
			}
			setFlyingResources(prev => [...prev, fly])
			return new Promise(resolve => {
				setTimeout(() => {
					setFlyingResources(prev => prev.filter(f => f.id !== id))
					onComplete?.()
					resolve()
				}, RESOURCE_FLY_MS)
			})
		},
		[],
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

	const flyResourceGrants = useCallback(
		(hexId: number, grants: { userId: string; resource: Resource; amount: number }[]) => {
			const from = hexIdToBitmap(hexId)
			for (const grant of grants) {
				for (let i = 0; i < grant.amount; i++) {
					const resource = grant.resource
					const userId = grant.userId
					const slotId = anchorRegistry.resourceSlotAnchorId(userId, resource)
					const playerId = anchorRegistry.playerAnchorId(userId)
					const to = resolveAnchorBitmap(slotId, undefined) ?? resolveAnchorBitmap(playerId)

					if (viewerUserId === userId) {
						setDisplayHand(prev => {
							if (!prev) return prev
							return deferIncoming(prev, { [resource]: 1 })
						})
					}

					const stagger = i * STAGGER_MS
					queueRef.current.enqueue(async () => {
						if (stagger > 0) await delay(stagger)
						await spawnFly(resource, from, to, () => {
							if (viewerUserId === userId) {
								setDisplayHand(prev => {
									if (!prev) return prev
									return commitIncoming(prev, resource, 1)
								})
							}
						})
					})
				}
			}
		},
		[spawnFly, anchorRegistry, resolveAnchorBitmap, viewerUserId],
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

			if (entry.kind === "hex_produced") {
				flyResourceGrants(entry.hexId, [...entry.grants])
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
		[
			board,
			highlightHexes,
			flyResourceGrants,
			flyBetweenPlayers,
			resolveAnchorBitmap,
			anchorRegistry,
			spawnFly,
		],
	)

	useEffect(() => {
		if (actionLog.length < lastIndexRef.current) {
			lastIndexRef.current = 0
			queueRef.current.clear()
			setHexHighlights([])
			setFlyingResources([])
		}

		const newEntries = actionLog.slice(lastIndexRef.current)
		const skipAnimations = newEntries.length >= CATCH_UP_THRESHOLD

		if (!skipAnimations) {
			for (const entry of newEntries) {
				processEntry(entry)
			}
		} else {
			queueRef.current.clear()
			setHexHighlights([])
			setFlyingResources([])
		}

		lastIndexRef.current = actionLog.length
	}, [actionLog, processEntry])

	return {
		hexHighlights,
		flyingResources,
		displayHand,
		setBoardViewport,
		setBoardView,
		setViewportSize,
	}
}
