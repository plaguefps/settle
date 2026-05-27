import type { IconProps } from "./icon-props"
import type { Terrain } from "@/game/types"
import { hexSvgForTerrain } from "./hex-path"
import { HexTerrainIcon } from "./hex-terrain-icon"

const TERRAIN = "mountains" satisfies Terrain

export const MOUNTAINS_HEX_SVG = hexSvgForTerrain(TERRAIN)

export function MountainsHex(props: IconProps) {
	return <HexTerrainIcon terrain={TERRAIN} {...props} />
}
