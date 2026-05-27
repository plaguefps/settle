import type { IconProps } from "./icon-props"
import type { Terrain } from "@/game/types"
import { hexSvgForTerrain } from "./hex-path"
import { HexTerrainIcon } from "./hex-terrain-icon"

const TERRAIN = "desert" satisfies Terrain

export const DESERT_HEX_SVG = hexSvgForTerrain(TERRAIN)

export function DesertHex(props: IconProps) {
	return <HexTerrainIcon terrain={TERRAIN} {...props} />
}
