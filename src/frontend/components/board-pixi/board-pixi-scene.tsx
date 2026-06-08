import type { BoardRenderAssets } from "@/frontend/components/board/board-draw-types"
import type { BoardViewState } from "@/frontend/components/board/board-view-state"
import type { PlacementPopController } from "@/frontend/components/board/placement-pop-controller"
import type { ReadonlyBoardSnapshot } from "@/shared/game/protocol/state/board"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { useApplication, useTick } from "@pixi/react"
import { Container, Sprite, Texture } from "pixi.js"
import { useCallback, useEffect, useMemo, useRef } from "react"
import {
	applyBoardStageTransform,
	BOARD_CANVAS_HEIGHT,
	BOARD_CANVAS_WIDTH,
} from "@/frontend/components/board-pixi/board-stage-transform"
import { setSpriteCanvasTexture } from "@/frontend/components/board-pixi/canvas-sprite-texture"
import { getBoardDrawOffset } from "@/frontend/components/board/board-bounds"
import { drawBoardPulses } from "@/frontend/components/board/board-draw"
import { drawPlacementPopOverlay } from "@/frontend/components/board/board-layers"
import { BOARD_HEX_SIZE } from "@/frontend/components/board/board-layout"
import {
	animatingKeysSignature,
	boardStaticContentKey,
	rebuildBoardStaticCache,
	type BoardStaticCache,
} from "@/frontend/components/board/board-static-cache"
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
	highlightIntersections: number[]
	highlightEdges: number[]
	selectableHexes?: number[]
	selectableEdges?: number[]
	selectableIntersections?: number[]
	onStageRef?: (stage: Container | null) => void
	/** Extra Pixi children (e.g. animation overlay) parented to the board stage. */
	overlayContainerRef?: React.RefObject<Container | null>
}

type LayerSprites = {
	stage: Container
	staticSprite: Sprite
	popSprite: Sprite
	pulseSprite: Sprite
	overlayContainer: Container
}

/** Imperative Pixi layers inside @pixi/react Application (canvas textures + pan/zoom). */
export function BoardPixiScene({
	view,
	viewportWidth,
	viewportHeight,
	board,
	gameState,
	buildAssets,
	assetsReady,
	placementPop,
	highlightIntersections,
	highlightEdges,
	selectableHexes,
	selectableEdges,
	selectableIntersections,
	onStageRef,
	overlayContainerRef,
}: BoardPixiSceneProps) {
	const { app } = useApplication()
	const layersRef = useRef<LayerSprites | null>(null)
	const staticCacheRef = useRef<BoardStaticCache | null>(null)
	const popCanvasRef = useRef<HTMLCanvasElement | null>(null)
	const pulseCanvasRef = useRef<HTMLCanvasElement | null>(null)
	const pulseStartRef = useRef(performance.now())
	const drawOffset = getBoardDrawOffset()

	const contentKey = useMemo(
		() =>
			boardStaticContentKey({
				board,
				gameState,
				highlightIntersections,
				highlightEdges,
				assetsReady,
			}),
		[board, gameState, highlightIntersections, highlightEdges, assetsReady],
	)

	const needsContinuousFrame = useCallback(() => {
		return (
			(selectableHexes?.length ?? 0) +
				(selectableEdges?.length ?? 0) +
				(selectableIntersections?.length ?? 0) >
				0 || placementPop.hasActiveAnimations()
		)
	}, [selectableHexes, selectableEdges, selectableIntersections, placementPop])

	useEffect(() => {
		if (!app) return

		const stage = new Container()
		const staticSprite = new Sprite(Texture.EMPTY)
		staticSprite.width = BOARD_CANVAS_WIDTH
		staticSprite.height = BOARD_CANVAS_HEIGHT

		const popSprite = new Sprite(Texture.EMPTY)
		popSprite.width = BOARD_CANVAS_WIDTH
		popSprite.height = BOARD_CANVAS_HEIGHT
		popSprite.visible = false

		const pulseSprite = new Sprite(Texture.EMPTY)
		pulseSprite.width = BOARD_CANVAS_WIDTH
		pulseSprite.height = BOARD_CANVAS_HEIGHT
		pulseSprite.visible = false

		const overlayContainer = new Container()
		if (overlayContainerRef) overlayContainerRef.current = overlayContainer

		stage.addChild(staticSprite)
		stage.addChild(popSprite)
		stage.addChild(pulseSprite)
		stage.addChild(overlayContainer)
		app.stage.addChild(stage)

		layersRef.current = { stage, staticSprite, popSprite, pulseSprite, overlayContainer }
		onStageRef?.(stage)

		popCanvasRef.current = document.createElement("canvas")
		pulseCanvasRef.current = document.createElement("canvas")
		popCanvasRef.current.width = BOARD_CANVAS_WIDTH
		popCanvasRef.current.height = BOARD_CANVAS_HEIGHT
		pulseCanvasRef.current.width = BOARD_CANVAS_WIDTH
		pulseCanvasRef.current.height = BOARD_CANVAS_HEIGHT

		return () => {
			onStageRef?.(null)
			if (overlayContainerRef) overlayContainerRef.current = null
			stage.destroy({ children: true })
			layersRef.current = null
			app.stage.removeChild(stage)
		}
	}, [app, onStageRef, overlayContainerRef])

	const paintFrame = useCallback(
		(now: number) => {
			const layers = layersRef.current
			if (!layers || viewportWidth <= 0) return

			placementPop.tick(now)

			const assets = buildAssets()
			if (!assets) return

			const playerColors = buildPlayerColorLookup(gameState)
			const renderParams = {
				hexSize: BOARD_HEX_SIZE,
				offsetX: drawOffset.offsetX,
				offsetY: drawOffset.offsetY,
				board,
				gameState,
				playerColors,
				highlightIntersections,
				highlightEdges,
			}
			const positions = intersectionPositions(BOARD_HEX_SIZE)
			const animKeys = placementPop.getAnimatingKeys()
			const placementScales = placementPop.getPlacementScales()

			staticCacheRef.current = rebuildBoardStaticCache(
				staticCacheRef.current,
				1,
				contentKey,
				animatingKeysSignature(animKeys),
				renderParams,
				assets,
				animKeys,
			)

			const cached = staticCacheRef.current
			if (cached) {
				setSpriteCanvasTexture(layers.staticSprite, cached.canvas)
			}

			const popCanvas = popCanvasRef.current
			if (popCanvas && animKeys.size > 0) {
				const ctx = popCanvas.getContext("2d")
				if (ctx) {
					ctx.clearRect(0, 0, BOARD_CANVAS_WIDTH, BOARD_CANVAS_HEIGHT)
					drawPlacementPopOverlay(ctx, renderParams, assets, placementScales, animKeys)
					setSpriteCanvasTexture(layers.popSprite, popCanvas)
					layers.popSprite.visible = true
				}
			} else {
				layers.popSprite.visible = false
			}

			const pulseCanvas = pulseCanvasRef.current
			const showPulses = needsContinuousFrame()
			if (pulseCanvas && showPulses) {
				const pulsePhase =
					((now - pulseStartRef.current) % ROBBER_TARGET_PULSE_MS) / ROBBER_TARGET_PULSE_MS
				const ctx = pulseCanvas.getContext("2d")
				if (ctx) {
					ctx.clearRect(0, 0, BOARD_CANVAS_WIDTH, BOARD_CANVAS_HEIGHT)
					drawBoardPulses(
						ctx,
						BOARD_HEX_SIZE,
						drawOffset.offsetX,
						drawOffset.offsetY,
						positions,
						selectableHexes,
						selectableEdges,
						selectableIntersections,
						pulsePhase,
					)
					setSpriteCanvasTexture(layers.pulseSprite, pulseCanvas)
					layers.pulseSprite.visible = true
				}
			} else {
				layers.pulseSprite.visible = false
			}

			applyBoardStageTransform(layers.stage, viewportWidth, viewportHeight, view)
		},
		[
			viewportWidth,
			viewportHeight,
			view,
			board,
			gameState,
			buildAssets,
			contentKey,
			drawOffset.offsetX,
			drawOffset.offsetY,
			highlightIntersections,
			highlightEdges,
			selectableHexes,
			selectableEdges,
			selectableIntersections,
			placementPop,
			needsContinuousFrame,
		],
	)

	useTick(
		useCallback(() => {
			paintFrame(performance.now())
		}, [paintFrame]),
	)

	useEffect(() => {
		paintFrame(performance.now())
	}, [paintFrame])

	return null
}
