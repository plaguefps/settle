import { TERRAIN_COLORS } from "@/lib/game-theme"
import { hexSvgWrapper, HEX_PATH, HEX_VIEW_BOX, HEX_WIDTH_RATIO } from "./hex-path"
import { iconSize, type IconProps } from "./icon-props"

const INNER = `<g transform="translate(50,48)"><path d="M0,-18 Q4 -8 0 0 Q-4 -8 0 -18" fill="#c49a10"/><path d="M-14,-10 Q-10 0 -14 10 Q-18 0 -14 -10" fill="#d4aa18"/><path d="M14,-10 Q18 0 14 10 Q10 0 14 -10" fill="#d4aa18"/><rect x="-4" y="8" width="8" height="12" fill="#8b6910"/></g>`

export const FIELDS_HEX_SVG = hexSvgWrapper(INNER, TERRAIN_COLORS.fields)

export function FieldsHex({ className, size }: IconProps) {
	const h = iconSize(size ?? 80)
	const w = h * HEX_WIDTH_RATIO
	return (
		<svg width={w} height={h} viewBox={HEX_VIEW_BOX} className={className} aria-hidden>
			<path d={HEX_PATH} fill={TERRAIN_COLORS.fields} />
			<g transform="translate(50,48)">
				<path d="M0,-18 Q4 -8 0 0 Q-4 -8 0 -18" fill="#c49a10" />
				<path d="M-14,-10 Q-10 0 -14 10 Q-18 0 -14 -10" fill="#d4aa18" />
				<path d="M14,-10 Q18 0 14 10 Q10 0 14 -10" fill="#d4aa18" />
				<rect x="-4" y="8" width="8" height="12" fill="#8b6910" />
			</g>
		</svg>
	)
}
