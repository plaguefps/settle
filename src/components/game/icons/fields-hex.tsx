import type { IconProps } from "./icon-props"
import type { Terrain } from "@/game/types"
import { hexSvgForTerrain } from "./hex-path"
import { HexTerrainIcon } from "./hex-terrain-icon"

const TERRAIN = "fields" satisfies Terrain

export const FIELDS_HEX_SVG = hexSvgForTerrain(TERRAIN)

export function FieldsHex(props: IconProps) {
	return <HexTerrainIcon terrain={TERRAIN} {...props} />
}
