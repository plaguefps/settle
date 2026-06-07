import type {
	BoardRenderSnapshot,
	BoardSceneBounds,
	GameAnimationEvent,
	PlayerPanelAnchor,
} from "@/frontend/components/board/pixi/types"
import { Application, Container, Graphics, Sprite, Text } from "pixi.js"
import { BOARD_CONTENT_BOUNDS, getBoardDrawOffset } from "@/frontend/components/board/board-bounds"
import {
	boardPx,
	BOARD_HEX_SIZE,
	CITY_ICON_SIZE,
	HEX_BORDER_WIDTH,
	NUMBER_TOKEN_LIFT,
	NUMBER_TOKEN_STYLE,
	ROAD_SEGMENT_COVER,
	ROAD_SEGMENT_EXTEND,
	ROAD_SEGMENT_HEIGHT,
	ROBBER_ICON_PX,
	ROBBER_ICON_Y_OFFSET,
	SETTLEMENT_ICON_SIZE,
} from "@/frontend/components/board/board-layout"
import {
	createInitialBoardView,
	type BoardViewState,
} from "@/frontend/components/board/board-view-state"
import {
	ensurePlayerPieceTextures,
	loadBoardSceneTextures,
	type BoardSceneTextures,
} from "@/frontend/components/board/pixi/asset-loader"
import { playBoardAnimation } from "@/frontend/components/board/pixi/board-animations"
import { hexBitmapCenter, hexVertices } from "@/frontend/components/board/pixi/hex-coordinates"
import { EDGE_INTERSECTIONS, HEX_COUNT, intersectionPositions } from "@/shared/game/topology/hexes"
import { NUMBER_PIPS } from "@/shared/lib/game-theme"

export type BoardScene = {
	renderState(snapshot: BoardRenderSnapshot): void
	play(event: GameAnimationEvent): Promise<void>
	resize(bounds: BoardSceneBounds): void
	updatePanelAnchors(anchors: PlayerPanelAnchor[]): void
	setView(view: BoardViewState): void
	getView(): BoardViewState
	destroy(): void
}

function drawHexPath(graphics: Graphics, cx: number, cy: number, hexSize: number): void {
	const verts = hexVertices(cx, cy, hexSize)
	graphics.poly(verts.map(v => ({ x: v.x, y: v.y })))
}

export async function createBoardScene(parent: HTMLElement): Promise<BoardScene> {
	const app = new Application()
	await app.init({
		backgroundAlpha: 0,
		resizeTo: parent,
		antialias: true,
		autoDensity: true,
		resolution: Math.min(window.devicePixelRatio || 1, 2.5),
	})

	parent.appendChild(app.canvas)

	const world = new Container()
	app.stage.addChild(world)

	const terrainLayer = new Container()
	const tokensLayer = new Container()
	const buildingsLayer = new Container()
	const robberLayer = new Container()
	const highlightsLayer = new Container()
	const flightLayer = new Container()
	const interactionLayer = new Container()

	world.addChild(terrainLayer)
	world.addChild(tokensLayer)
	world.addChild(buildingsLayer)
	world.addChild(robberLayer)
	world.addChild(highlightsLayer)
	world.addChild(flightLayer)
	world.addChild(interactionLayer)

	let textures: BoardSceneTextures | null = null
	let snapshot: BoardRenderSnapshot | null = null
	let panelAnchors: PlayerPanelAnchor[] = []
	let view: BoardViewState = { panX: 0, panY: 0, zoom: 1 }
	let bounds: BoardSceneBounds = { width: 1, height: 1 }
	let animationGeneration = 0
	const animationAbort = new AbortController()

	const { offsetX, offsetY } = getBoardDrawOffset()
	const positions = intersectionPositions(BOARD_HEX_SIZE)

	const worldToScreen = (bitmapX: number, bitmapY: number) => {
		const cx = bounds.width / 2
		const cy = bounds.height / 2
		const screenX = cx + view.panX + view.zoom * (bitmapX - BOARD_CONTENT_BOUNDS.centerX)
		const screenY = cy + view.panY + view.zoom * (bitmapY - BOARD_CONTENT_BOUNDS.centerY)
		return { x: screenX, y: screenY }
	}

	const applyWorldTransform = () => {
		const cx = bounds.width / 2
		const cy = bounds.height / 2
		world.position.set(cx + view.panX, cy + view.panY)
		world.scale.set(view.zoom)
		world.pivot.set(BOARD_CONTENT_BOUNDS.centerX, BOARD_CONTENT_BOUNDS.centerY)
	}

	const renderTerrain = () => {
		terrainLayer.removeChildren()
		if (!snapshot || !textures) return

		for (let h = 0; h < HEX_COUNT; h++) {
			const hex = snapshot.hexes[h]
			if (!hex) continue
			const center = hexBitmapCenter(h, BOARD_HEX_SIZE)
			const texture = textures.terrains.get(hex.terrain)
			const container = new Container()
			container.position.set(center.x, center.y)

			if (texture) {
				const sprite = new Sprite(texture)
				const size = BOARD_HEX_SIZE * 2.1
				sprite.width = size
				sprite.height = size
				sprite.anchor.set(0.5)
				const mask = new Graphics()
				drawHexPath(mask, 0, 0, BOARD_HEX_SIZE)
				mask.fill(0xffffff)
				container.addChild(sprite)
				container.addChild(mask)
				container.mask = mask
			} else {
				const fallback = new Graphics()
				drawHexPath(fallback, 0, 0, BOARD_HEX_SIZE)
				fallback.fill(0x888888)
				container.addChild(fallback)
			}

			const border = new Graphics()
			drawHexPath(border, 0, 0, BOARD_HEX_SIZE)
			border.stroke({ color: 0x000000, width: boardPx(HEX_BORDER_WIDTH), alpha: 0.28 })
			container.addChild(border)

			terrainLayer.addChild(container)
		}
	}

	const renderNumberTokens = () => {
		tokensLayer.removeChildren()
		if (!snapshot || !textures) return

		for (const hex of snapshot.hexes) {
			if (hex.number === null) continue
			const center = hexBitmapCenter(hex.hexId, BOARD_HEX_SIZE)
			const isHot = hex.number === 6 || hex.number === 8
			const style = NUMBER_TOKEN_STYLE[isHot ? "hot" : "normal"]
			const radius = boardPx(style.radius)
			const tokenCy = center.y - boardPx(NUMBER_TOKEN_LIFT)
			const container = new Container()
			container.position.set(center.x, tokenCy)

			if (textures.numberToken) {
				const disc = new Sprite(textures.numberToken)
				const discSize = radius * 2.35
				disc.width = discSize
				disc.height = discSize
				disc.anchor.set(0.5)
				container.addChild(disc)
			} else {
				const disc = new Graphics()
				disc.circle(0, 0, radius)
				disc.fill(0xe8d4b0)
				disc.stroke({ color: 0x8b6914, width: boardPx(1.5) })
				container.addChild(disc)
			}

			const label = new Text({
				text: String(hex.number),
				style: {
					fill: isHot ? 0xb91c1c : 0x1a1a1a,
					fontSize: boardPx(style.font),
					fontFamily: "Georgia, serif",
					fontWeight: "bold",
				},
			})
			label.anchor.set(0.5)
			label.y = boardPx(2)
			container.addChild(label)

			const pips = NUMBER_PIPS[hex.number] ?? 0
			if (pips > 0) {
				const pipGraphics = new Graphics()
				const spacing = boardPx(5)
				const pipY = boardPx(style.stackGap) + boardPx(2)
				const startX = -((pips - 1) * spacing) / 2
				for (let i = 0; i < pips; i++) {
					pipGraphics.circle(startX + i * spacing, pipY, boardPx(1.5))
					pipGraphics.fill(isHot ? 0xb91c1c : 0x1a1a1a)
				}
				container.addChild(pipGraphics)
			}

			tokensLayer.addChild(container)
		}
	}

	const renderRoads = () => {
		const roadsContainer = buildingsLayer.getChildByLabel("roads") as Container | null
		if (roadsContainer) roadsContainer.destroy({ children: true })
		const roads = new Container()
		roads.label = "roads"
		buildingsLayer.addChildAt(roads, 0)

		if (!snapshot || !textures) return

		for (const road of snapshot.roads) {
			const ends = EDGE_INTERSECTIONS[road.edgeId]
			if (!ends) continue
			const [a, b] = ends
			const pa = positions[a]
			const pb = positions[b]
			if (!pa || !pb) continue

			const x1 = pa.x + offsetX
			const y1 = pa.y + offsetY
			const x2 = pb.x + offsetX
			const y2 = pb.y + offsetY
			const mx = (x1 + x2) / 2
			const my = (y1 + y2) / 2
			const angle = Math.atan2(y2 - y1, x2 - x1)
			const length = Math.hypot(x2 - x1, y2 - y1)
			const extend = boardPx(ROAD_SEGMENT_EXTEND)
			const drawLength = length * ROAD_SEGMENT_COVER + extend * 2
			const height = boardPx(ROAD_SEGMENT_HEIGHT)

			const texture = textures.roads.get(road.color)
			if (!texture) continue

			const sprite = new Sprite(texture)
			sprite.anchor.set(0.5)
			sprite.position.set(mx, my)
			sprite.rotation = angle
			sprite.width = drawLength
			sprite.height = height
			roads.addChild(sprite)
		}
	}

	const renderBuildings = () => {
		const buildingsContainer = buildingsLayer.getChildByLabel("buildings") as Container | null
		if (buildingsContainer) buildingsContainer.destroy({ children: true })
		const buildings = new Container()
		buildings.label = "buildings"
		buildingsLayer.addChild(buildings)

		if (!snapshot || !textures) return

		for (const building of snapshot.buildings) {
			const px = building.position.x + offsetX
			const py = building.position.y + offsetY
			const isCity = building.kind === "city"
			const texture = isCity
				? textures.cities.get(building.color)
				: textures.settlements.get(building.color)
			if (!texture) continue

			const sprite = new Sprite(texture)
			const size = isCity ? CITY_ICON_SIZE : SETTLEMENT_ICON_SIZE
			sprite.anchor.set(0.5, 0.85)
			sprite.position.set(px, py)
			sprite.width = size
			sprite.height = size
			buildings.addChild(sprite)
		}
	}

	const renderRobber = () => {
		robberLayer.removeChildren()
		if (!snapshot || !textures) return

		const center = hexBitmapCenter(snapshot.robberHexId, BOARD_HEX_SIZE)
		if (textures.robber) {
			const sprite = new Sprite(textures.robber)
			const size = boardPx(ROBBER_ICON_PX)
			sprite.anchor.set(0.5)
			sprite.position.set(center.x, center.y + boardPx(ROBBER_ICON_Y_OFFSET))
			sprite.width = size
			sprite.height = size
			robberLayer.addChild(sprite)
		} else {
			const g = new Graphics()
			g.circle(center.x, center.y, boardPx(ROBBER_ICON_PX) / 2)
			g.fill(0x1f2937)
			robberLayer.addChild(g)
		}
	}

	const renderHighlights = () => {
		highlightsLayer.removeChildren()
		if (!snapshot) return

		const { highlights } = snapshot
		const pulse = 0.75 + 0.25 * Math.sin(performance.now() / 200)

		for (const hexId of highlights.selectableHexIds) {
			const center = hexBitmapCenter(hexId, BOARD_HEX_SIZE)
			const g = new Graphics()
			g.circle(center.x, center.y, BOARD_HEX_SIZE * 0.42 * pulse)
			g.stroke({ color: 0xfde047, width: 3, alpha: 0.8 })
			highlightsLayer.addChild(g)
		}

		for (const intersectionId of highlights.selectableIntersectionIds) {
			const pos = positions[intersectionId]
			if (!pos) continue
			const g = new Graphics()
			g.circle(pos.x + offsetX, pos.y + offsetY, boardPx(14) * pulse)
			g.stroke({ color: 0xfde047, width: boardPx(2.5), alpha: 0.85 })
			highlightsLayer.addChild(g)
		}

		if (highlights.diceHighlightTotal && highlights.diceHighlightTotal !== 7) {
			for (const hex of snapshot.hexes) {
				if (hex.number !== highlights.diceHighlightTotal) continue
				if (hex.hexId === snapshot.robberHexId) continue
				const center = hexBitmapCenter(hex.hexId, BOARD_HEX_SIZE)
				const g = new Graphics()
				g.circle(center.x, center.y, BOARD_HEX_SIZE * 0.38)
				g.fill({ color: 0xfbbf24, alpha: 0.12 })
				highlightsLayer.addChild(g)
			}
		}
	}

	const renderAll = () => {
		renderTerrain()
		renderNumberTokens()
		renderRoads()
		renderBuildings()
		renderRobber()
		renderHighlights()
		applyWorldTransform()
	}

	const ensureTextures = async (colors: string[]) => {
		if (!textures) {
			textures = await loadBoardSceneTextures(colors)
			renderAll()
			return
		}
		await ensurePlayerPieceTextures(textures, colors)
	}

	interactionLayer.eventMode = "none"

	return {
		renderState(next: BoardRenderSnapshot) {
			snapshot = next
			const colors = Object.values(next.playerColors)
			void ensureTextures(colors).then(() => {
				if (snapshot === next) renderAll()
			})
		},

		async play(event: GameAnimationEvent) {
			if (!textures) return
			const gen = ++animationGeneration
			await playBoardAnimation(event, {
				flightLayer,
				highlightLayer: highlightsLayer,
				textures,
				panelAnchors,
				viewportWidth: bounds.width,
				viewportHeight: bounds.height,
				worldToScreen,
				signal: animationAbort.signal,
			})
			void gen
		},

		resize(next: BoardSceneBounds) {
			bounds = next
			if (
				bounds.width > 0 &&
				bounds.height > 0 &&
				view.zoom === 1 &&
				view.panX === 0 &&
				view.panY === 0
			) {
				view = createInitialBoardView(bounds.width, bounds.height)
			}
			app.renderer.resize(bounds.width, bounds.height)
			interactionLayer.hitArea = app.screen
			applyWorldTransform()
		},

		updatePanelAnchors(anchors: PlayerPanelAnchor[]) {
			panelAnchors = anchors
		},

		setView(next: BoardViewState) {
			view = next
			applyWorldTransform()
		},

		getView() {
			return view
		},

		destroy() {
			animationAbort.abort()
			app.destroy(true, { children: true })
		},
	}
}
