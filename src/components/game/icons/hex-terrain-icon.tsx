import type { Terrain } from "@/game/types"
import { hexSvgForTerrain, HEX_WIDTH_RATIO } from "./hex-path"
import { iconSize, type IconProps } from "./icon-props"

type HexTerrainIconProps = IconProps & {
	terrain: Terrain
}

export function HexTerrainIcon({ terrain, className, size }: HexTerrainIconProps) {
	const h = iconSize(size ?? 80)
	const w = h * HEX_WIDTH_RATIO
	const src = `data:image/svg+xml,${encodeURIComponent(hexSvgForTerrain(terrain, 100))}`

	return <img src={src} width={w} height={h} className={className} alt="" aria-hidden />
}
