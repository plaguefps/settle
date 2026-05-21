import { TERRAIN_COLORS } from "@/lib/game-theme"
import { hexSvgWrapper, HEX_PATH, HEX_VIEW_BOX, HEX_WIDTH_RATIO } from "./hex-path"
import { iconSize, type IconProps } from "./icon-props"

const INNER = `<g transform="translate(50,45)"><rect x="-18" y="4" width="12" height="6" rx="1" fill="#8b3a18"/><rect x="-4" y="0" width="12" height="6" rx="1" fill="#a84820"/><rect x="8" y="4" width="12" height="6" rx="1" fill="#8b3a18"/><rect x="-10" y="12" width="20" height="6" rx="1" fill="#6b2e12"/></g>`

export const HILLS_HEX_SVG = hexSvgWrapper(INNER, TERRAIN_COLORS.hills)

export function HillsHex({ className, size }: IconProps) {
	const h = iconSize(size ?? 80)
	const w = h * HEX_WIDTH_RATIO
	return (
		<svg width={w} height={h} viewBox={HEX_VIEW_BOX} className={className} aria-hidden>
			<path d={HEX_PATH} fill={TERRAIN_COLORS.hills} />
			<g transform="translate(50,45)">
				<rect x="-18" y="4" width="12" height="6" rx="1" fill="#8b3a18" />
				<rect x="-4" y="0" width="12" height="6" rx="1" fill="#a84820" />
				<rect x="8" y="4" width="12" height="6" rx="1" fill="#8b3a18" />
				<rect x="-10" y="12" width="20" height="6" rx="1" fill="#6b2e12" />
			</g>
		</svg>
	)
}
