import type { Terrain } from "@/game/types"
import { DESERT_HEX_SVG } from "./desert-hex"
import { FIELDS_HEX_SVG } from "./fields-hex"
import { FOREST_HEX_SVG } from "./forest-hex"
import { HILLS_HEX_SVG } from "./hills-hex"
import { MOUNTAINS_HEX_SVG } from "./mountains-hex"
import { PASTURE_HEX_SVG } from "./pasture-hex"

export const TERRAIN_HEX_SVGS: Record<Terrain, string> = {
	forest: FOREST_HEX_SVG,
	hills: HILLS_HEX_SVG,
	pasture: PASTURE_HEX_SVG,
	fields: FIELDS_HEX_SVG,
	mountains: MOUNTAINS_HEX_SVG,
	desert: DESERT_HEX_SVG,
}
