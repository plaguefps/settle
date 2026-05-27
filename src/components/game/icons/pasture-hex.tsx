import type { IconProps } from "./icon-props"
import type { Terrain } from "@/game/types"
import { hexSvgForTerrain } from "./hex-path"
import { HexTerrainIcon } from "./hex-terrain-icon"

const TERRAIN = "pasture" satisfies Terrain

export const PASTURE_HEX_SVG = hexSvgForTerrain(TERRAIN)

export function PastureHex(props: IconProps) {
	return <HexTerrainIcon terrain={TERRAIN} {...props} />
}
