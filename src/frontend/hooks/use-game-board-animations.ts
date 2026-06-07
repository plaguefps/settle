import type { BoardScene } from "@/frontend/components/board/pixi/board-scene"
import type { GameAnimationEvent } from "@/frontend/components/board/pixi/types"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { useEffect, useRef } from "react"
import {
	animationEventsFromLogDiff,
	turnChangedEvent,
} from "@/frontend/components/board/pixi/animation-events"
import { AnimationQueue } from "@/frontend/components/board/pixi/animation-queue"

/** Wires game-state transitions to the Pixi animation queue. */
export function useGameBoardAnimations(
	scene: BoardScene | null,
	publicState: GamePublicState | null,
) {
	const queueRef = useRef<AnimationQueue | null>(null)
	const prevLogLenRef = useRef(0)
	const prevPlayerRef = useRef<string | null>(null)
	const prevRobberHexRef = useRef<number | null>(null)

	useEffect(() => {
		if (!scene) return

		const queue = new AnimationQueue(async (event: GameAnimationEvent) => {
			await scene.play(event)
		})
		queueRef.current = queue

		return () => {
			queue.cancelAll()
			queueRef.current = null
		}
	}, [scene])

	useEffect(() => {
		const queue = queueRef.current
		if (!queue || !publicState) return

		const log = publicState.actionLog ?? []
		const prevLen = prevLogLenRef.current
		const robberHex = publicState.board?.robberHexId ?? null

		const logEvents = animationEventsFromLogDiff(
			log.slice(0, prevLen),
			log,
			publicState,
			prevRobberHexRef.current ?? robberHex,
		)
		const turnEvent = turnChangedEvent(prevPlayerRef.current, publicState.currentPlayerId)

		for (const event of logEvents) queue.enqueue(event)
		if (turnEvent) queue.enqueue(turnEvent)

		prevLogLenRef.current = log.length
		prevPlayerRef.current = publicState.currentPlayerId
		if (robberHex !== null) prevRobberHexRef.current = robberHex
	}, [publicState, scene])

	return queueRef
}
