import type { IconProps } from "./icon-props"
import type { Terrain } from "@/game/types"
import { hexSvgForTerrain } from "./hex-path"
import { HexTerrainIcon } from "./hex-terrain-icon"

const TERRAIN = "hills" satisfies Terrain

export const HILLS_HEX_SVG = hexSvgForTerrain(TERRAIN)

export function HillsHex(props: IconProps) {
	return <HexTerrainIcon terrain={TERRAIN} {...props} />
}
