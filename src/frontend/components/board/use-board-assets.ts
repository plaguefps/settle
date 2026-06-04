import type {
	BoardPieceImages,
	BoardRenderAssets,
} from "@/frontend/components/board/board-draw-types"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { Resource, Terrain } from "@/shared/game/types"
import { useCallback, useEffect, useRef, useState } from "react"
import { CITY_ICON_SIZE, SETTLEMENT_ICON_SIZE } from "@/frontend/components/board/board-layout"
import {
	cityPieceSvg,
	roadSegmentSvg,
	settlementPieceSvg,
} from "@/frontend/components/board/board-piece-svgs"
import {
	fingerprintPlayerColors,
	parsePlayerColorFingerprint,
} from "@/frontend/components/board/player-colors"
import {
	BOARD_NUMBER_TOKEN_URL,
	BOARD_ROBBER_URL,
	RESOURCE_IMAGE_URL,
	TERRAIN_IMAGE_URL,
} from "@/shared/lib/game-image-assets"
import { loadImage } from "@/shared/lib/load-image"
import { svgStringToImage } from "@/shared/lib/svg-to-image"

const HIGHLIGHT_ROAD_COLOR = "#fde047"

/** React hook for board assets. */
export function useBoardAssets(gameState: GamePublicState | null) {
	const terrainImagesRef = useRef<Map<Terrain, HTMLImageElement>>(new Map())
	const resourceImagesRef = useRef<Map<Resource, HTMLImageElement>>(new Map())
	const robberImageRef = useRef<HTMLImageElement | null>(null)
	const numberTokenImageRef = useRef<HTMLImageElement | null>(null)
	const pieceImagesRef = useRef<Map<string, BoardPieceImages>>(new Map())
	const roadImagesRef = useRef<Map<string, HTMLImageElement>>(new Map())
	const highlightRoadRef = useRef<HTMLImageElement | null>(null)
	const [assetsReady, setAssetsReady] = useState(0)

	useEffect(() => {
		let cancelled = false
		const terrainsWithImages = Object.keys(TERRAIN_IMAGE_URL) as Terrain[]
		const resourcesWithImages = Object.keys(RESOURCE_IMAGE_URL) as Resource[]

		void Promise.all([
			...terrainsWithImages.map(async t => {
				const img = await loadImage(TERRAIN_IMAGE_URL[t])
				if (!cancelled) terrainImagesRef.current.set(t, img)
			}),
			...resourcesWithImages.map(async r => {
				const img = await loadImage(RESOURCE_IMAGE_URL[r])
				if (!cancelled) resourceImagesRef.current.set(r, img)
			}),
			loadImage(BOARD_ROBBER_URL).then(img => {
				if (!cancelled) robberImageRef.current = img
			}),
			loadImage(BOARD_NUMBER_TOKEN_URL).then(img => {
				if (!cancelled) numberTokenImageRef.current = img
			}),
			svgStringToImage(roadSegmentSvg(HIGHLIGHT_ROAD_COLOR), 100, 10).then(img => {
				if (!cancelled) highlightRoadRef.current = img
			}),
		]).then(() => {
			if (!cancelled) setAssetsReady(n => n + 1)
		})

		return () => {
			cancelled = true
		}
	}, [])

	const playerColorsKey = gameState ? fingerprintPlayerColors(gameState.players) : ""

	useEffect(() => {
		if (!playerColorsKey) return
		const colors = parsePlayerColorFingerprint(playerColorsKey)
		const missingPieces = colors.filter(c => !pieceImagesRef.current.has(c))
		const missingRoads = colors.filter(c => !roadImagesRef.current.has(c))

		const tasks: Promise<void>[] = []

		if (missingPieces.length > 0) {
			tasks.push(
				Promise.all(
					missingPieces.map(async color => {
						const [settlement, city] = await Promise.all([
							svgStringToImage(
								settlementPieceSvg(color),
								SETTLEMENT_ICON_SIZE * 2,
								SETTLEMENT_ICON_SIZE * 2,
							),
							svgStringToImage(cityPieceSvg(color), CITY_ICON_SIZE * 2, CITY_ICON_SIZE * 2),
						])
						pieceImagesRef.current.set(color, { settlement, city })
					}),
				).then(() => undefined),
			)
		}

		if (missingRoads.length > 0) {
			tasks.push(
				Promise.all(
					missingRoads.map(async color => {
						const img = await svgStringToImage(roadSegmentSvg(color), 200, 20)
						roadImagesRef.current.set(color, img)
					}),
				).then(() => undefined),
			)
		}

		if (tasks.length === 0) return

		void Promise.all(tasks).then(() => {
			const paletteReady = colors.every(
				c => pieceImagesRef.current.has(c) && roadImagesRef.current.has(c),
			)
			if (paletteReady) setAssetsReady(n => n + 1)
		})
	}, [playerColorsKey])

	const buildAssets = useCallback((): BoardRenderAssets | null => {
		if (!highlightRoadRef.current) return null
		return {
			terrainImages: terrainImagesRef.current,
			resourceImages: resourceImagesRef.current,
			robberImage: robberImageRef.current,
			numberTokenImage: numberTokenImageRef.current,
			pieceImages: pieceImagesRef.current,
			roadImages: roadImagesRef.current,
			highlightRoadImage: highlightRoadRef.current,
		}
	}, [])

	return { assetsReady, buildAssets }
}
