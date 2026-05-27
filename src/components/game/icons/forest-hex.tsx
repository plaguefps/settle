import type { IconProps } from "./icon-props"
import type { Terrain } from "@/game/types"
import { hexSvgForTerrain } from "./hex-path"
import { HexTerrainIcon } from "./hex-terrain-icon"

const TERRAIN = "forest" satisfies Terrain

export const FOREST_HEX_SVG = hexSvgForTerrain(TERRAIN)

export function ForestHex(props: IconProps) {
	return <HexTerrainIcon terrain={TERRAIN} {...props} />
}
