import type {
	BoardPieceImages,
	BoardRenderAssets,
} from "@/frontend/components/board/board-draw-types"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { Resource, Terrain } from "@/shared/game/types"
import { Assets, Texture } from "pixi.js"
import { useCallback, useEffect, useRef, useState } from "react"
import {
	configureBoardTexture,
	maxPortIconTexturePx,
	rasterizeImageToBoardTexture,
} from "@/frontend/components/board-pixi/pixi-board-texture"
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

function imageToTexture(img: HTMLImageElement): Texture {
	const texture = Texture.from(img)
	texture.source.update()
	configureBoardTexture(texture)
	return texture
}

async function loadUrlTexture(url: string): Promise<Texture> {
	const texture = await Assets.load(url)
	configureBoardTexture(texture)
	return texture
}

/** React hook for Pixi board textures. */
export function useBoardAssets(gameState: GamePublicState | null) {
	const terrainTexturesRef = useRef<Map<Terrain, Texture>>(new Map())
	const resourceTexturesRef = useRef<Map<Resource, Texture>>(new Map())
	const robberTextureRef = useRef<Texture | null>(null)
	const numberTokenTextureRef = useRef<Texture | null>(null)
	const pieceImagesRef = useRef<Map<string, BoardPieceImages>>(new Map())
	const roadTexturesRef = useRef<Map<string, Texture>>(new Map())
	const [assetsReady, setAssetsReady] = useState(0)

	useEffect(() => {
		let cancelled = false
		const terrainsWithImages = Object.keys(TERRAIN_IMAGE_URL) as Terrain[]
		const resourcesWithImages = Object.keys(RESOURCE_IMAGE_URL) as Resource[]

		void Promise.all([
			...terrainsWithImages.map(async t => {
				const tex = await loadUrlTexture(TERRAIN_IMAGE_URL[t])
				if (!cancelled) terrainTexturesRef.current.set(t, tex)
			}),
			...resourcesWithImages.map(async r => {
				const img = await loadImage(RESOURCE_IMAGE_URL[r])
				const tex = rasterizeImageToBoardTexture(img, maxPortIconTexturePx())
				if (!cancelled) resourceTexturesRef.current.set(r, tex)
			}),
			loadUrlTexture(BOARD_ROBBER_URL).then(tex => {
				if (!cancelled) robberTextureRef.current = tex
			}),
			loadUrlTexture(BOARD_NUMBER_TOKEN_URL).then(tex => {
				if (!cancelled) numberTokenTextureRef.current = tex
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
		const missingRoads = colors.filter(c => !roadTexturesRef.current.has(c))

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
						pieceImagesRef.current.set(color, {
							settlement: imageToTexture(settlement),
							city: imageToTexture(city),
						})
					}),
				).then(() => undefined),
			)
		}

		if (missingRoads.length > 0) {
			tasks.push(
				Promise.all(
					missingRoads.map(async color => {
						const img = await svgStringToImage(roadSegmentSvg(color), 200, 20)
						roadTexturesRef.current.set(color, imageToTexture(img))
					}),
				).then(() => undefined),
			)
		}

		if (tasks.length === 0) return

		void Promise.all(tasks).then(() => {
			const paletteReady = colors.every(
				c => pieceImagesRef.current.has(c) && roadTexturesRef.current.has(c),
			)
			if (paletteReady) setAssetsReady(n => n + 1)
		})
	}, [playerColorsKey])

	const buildAssets = useCallback((): BoardRenderAssets | null => {
		if (!numberTokenTextureRef.current) return null
		return {
			terrainTextures: terrainTexturesRef.current,
			resourceTextures: resourceTexturesRef.current,
			robberTexture: robberTextureRef.current,
			numberTokenTexture: numberTokenTextureRef.current,
			pieceImages: pieceImagesRef.current,
			roadTextures: roadTexturesRef.current,
		}
	}, [])

	return { assetsReady, buildAssets }
}
