import type { BoardPixiSelectableProps } from "@/frontend/components/board-pixi/board-pixi-props"
import type { BoardRenderAssets } from "@/frontend/components/board/board-draw-types"
import type { BoardViewState } from "@/frontend/components/board/board-view-state"
import type { PlacementPopController } from "@/frontend/components/board/placement-pop-controller"
import type { ReadonlyBoardSnapshot } from "@/shared/game/protocol/state/board"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { useApplication, useTick } from "@pixi/react"
import { Container, Graphics } from "pixi.js"
import { useCallback, useEffect, useMemo, useRef } from "react"
import { applyBoardStageTransform } from "@/frontend/components/board-pixi/board-stage-transform"
import { drawPixiBoardPulses } from "@/frontend/components/board-pixi/pixi-board-pulses"
import {
	syncPixiBoardStatic,
	type PixiStaticLayerState,
} from "@/frontend/components/board-pixi/pixi-board-static"
import { syncPixiPlacementPop } from "@/frontend/components/board-pixi/pixi-placement-pop"
import { getBoardDrawOffset } from "@/frontend/components/board/board-bounds"
import {
	animatingKeysSignature,
	boardStaticContentKey,
} from "@/frontend/components/board/board-content-key"
import { BOARD_HEX_SIZE } from "@/frontend/components/board/board-layout"
import { buildPlayerColorLookup } from "@/frontend/components/board/player-colors"
import { intersectionPositions } from "@/shared/game/topology/hexes"

const ROBBER_TARGET_PULSE_MS = 1200

type BoardPixiSceneProps = {
	view: BoardViewState
	viewportWidth: number
	viewportHeight: number
	board: ReadonlyBoardSnapshot
	gameState: GamePublicState | null
	buildAssets: () => BoardRenderAssets | null
	assetsReady: number
	placementPop: PlacementPopController
	onStageRef?: (stage: Container | null) => void
	overlayContainerRef?: React.RefObject<Container | null>
	selectable: BoardPixiSelectableProps
}

type LayerContainers = {
	stage: Container
	staticLayer: Container
	popLayer: Container
	pulseGfx: Graphics
	overlayContainer: Container
}

/** Imperative native Pixi board layers inside @pixi/react Application. */
export function BoardPixiScene({
	view,
	viewportWidth,
	viewportHeight,
	board,
	gameState,
	buildAssets,
	assetsReady,
	placementPop,
	selectable,
	onStageRef,
	overlayContainerRef,
}: BoardPixiSceneProps) {
	const { app } = useApplication()
	const layersRef = useRef<LayerContainers | null>(null)
	const staticStateRef = useRef<PixiStaticLayerState | null>(null)
	const pulseStartRef = useRef(0)
	const wasAnimatingRef = useRef(false)
	const drawOffset = getBoardDrawOffset()

	useEffect(() => {
		pulseStartRef.current = performance.now()
	}, [])

	const { selectableHexes, selectableEdges, selectableIntersections } = selectable

	const contentKey = useMemo(
		() =>
			boardStaticContentKey({
				board,
				gameState,
				assetsReady,
			}),
		[board, gameState, assetsReady],
	)

	const hasSelectableTargets = useMemo(
		() =>
			(selectableHexes?.length ?? 0) +
				(selectableEdges?.length ?? 0) +
				(selectableIntersections?.length ?? 0) >
			0,
		[selectableHexes, selectableEdges, selectableIntersections],
	)

	useEffect(() => {
		if (!app) return

		const stage = new Container()
		const staticLayer = new Container()
		const popLayer = new Container()
		const pulseGfx = new Graphics()
		pulseGfx.visible = false

		const overlayContainer = new Container()
		if (overlayContainerRef) overlayContainerRef.current = overlayContainer

		stage.addChild(staticLayer)
		stage.addChild(popLayer)
		stage.addChild(pulseGfx)
		stage.addChild(overlayContainer)
		app.stage.addChild(stage)

		layersRef.current = { stage, staticLayer, popLayer, pulseGfx, overlayContainer }
		onStageRef?.(stage)

		return () => {
			onStageRef?.(null)
			if (overlayContainerRef) overlayContainerRef.current = null
			staticStateRef.current = null
			stage.destroy({ children: true })
			layersRef.current = null
			app.stage.removeChild(stage)
		}
	}, [app, onStageRef, overlayContainerRef])

	const buildRenderParams = useCallback(() => {
		return {
			hexSize: BOARD_HEX_SIZE,
			offsetX: drawOffset.offsetX,
			offsetY: drawOffset.offsetY,
			board,
			gameState,
			playerColors: buildPlayerColorLookup(gameState),
		}
	}, [drawOffset.offsetX, drawOffset.offsetY, board, gameState])

	const paintStaticLayers = useCallback(() => {
		const layers = layersRef.current
		if (!layers || viewportWidth <= 0) return

		const assets = buildAssets()
		if (!assets) return

		const renderParams = buildRenderParams()
		const animKeys = placementPop.getAnimatingKeys()

		staticStateRef.current = syncPixiBoardStatic(
			layers.staticLayer,
			staticStateRef.current,
			contentKey,
			animatingKeysSignature(animKeys),
			renderParams,
			assets,
			animKeys,
		)

		if (animKeys.size > 0) {
			syncPixiPlacementPop(
				layers.popLayer,
				renderParams,
				assets,
				placementPop.getPlacementScales(),
				animKeys,
			)
			layers.popLayer.visible = true
		} else {
			layers.popLayer.removeChildren().forEach(child => child.destroy({ children: true }))
			layers.popLayer.visible = false
		}
	}, [viewportWidth, buildAssets, buildRenderParams, contentKey, placementPop])

	const applyStageTransform = useCallback(() => {
		const layers = layersRef.current
		if (!layers || viewportWidth <= 0) return
		applyBoardStageTransform(layers.stage, viewportWidth, viewportHeight, view)
	}, [viewportWidth, viewportHeight, view])

	const paintAnimatedLayers = useCallback(
		(now: number) => {
			const layers = layersRef.current
			if (!layers || viewportWidth <= 0) return

			const animating = placementPop.hasActiveAnimations()
			if (animating) {
				placementPop.tick(now)
				paintStaticLayers()
			} else if (wasAnimatingRef.current) {
				paintStaticLayers()
			}
			wasAnimatingRef.current = animating

			if (hasSelectableTargets) {
				const pulsePhase =
					((now - pulseStartRef.current) % ROBBER_TARGET_PULSE_MS) / ROBBER_TARGET_PULSE_MS
				const positions = intersectionPositions(BOARD_HEX_SIZE)
				layers.pulseGfx.clear()
				drawPixiBoardPulses(
					layers.pulseGfx,
					BOARD_HEX_SIZE,
					drawOffset.offsetX,
					drawOffset.offsetY,
					positions,
					selectableHexes,
					selectableEdges,
					selectableIntersections,
					pulsePhase,
				)
				layers.pulseGfx.visible = true
			} else {
				layers.pulseGfx.clear()
				layers.pulseGfx.visible = false
			}
		},
		[
			viewportWidth,
			hasSelectableTargets,
			drawOffset.offsetX,
			drawOffset.offsetY,
			selectableHexes,
			selectableEdges,
			selectableIntersections,
			placementPop,
			paintStaticLayers,
		],
	)

	useEffect(() => {
		paintStaticLayers()
	}, [paintStaticLayers])

	useEffect(() => {
		if (hasSelectableTargets) return
		const layers = layersRef.current
		if (!layers) return
		layers.pulseGfx.clear()
		layers.pulseGfx.visible = false
	}, [hasSelectableTargets])

	useEffect(() => {
		applyStageTransform()
	}, [applyStageTransform])

	const needsAnimationTick = useCallback(() => {
		return hasSelectableTargets || placementPop.hasActiveAnimations()
	}, [hasSelectableTargets, placementPop])

	useTick(
		useCallback(() => {
			if (!needsAnimationTick()) return
			paintAnimatedLayers(performance.now())
		}, [needsAnimationTick, paintAnimatedLayers]),
	)

	return null
}
