import { TERRAIN_COLORS } from "@/lib/game-theme"
import { hexSvgWrapper, HEX_PATH, HEX_VIEW_BOX, HEX_WIDTH_RATIO } from "./hex-path"
import { iconSize, type IconProps } from "./icon-props"

const INNER = `<g transform="translate(50,48)"><ellipse cx="0" cy="4" rx="20" ry="14" fill="#f5f5f0"/><ellipse cx="-8" cy="0" rx="8" ry="8" fill="#fff"/><ellipse cx="8" cy="0" rx="8" ry="8" fill="#fff"/><rect x="-4" y="-14" width="8" height="6" rx="2" fill="#3d3d30"/></g>`

export const PASTURE_HEX_SVG = hexSvgWrapper(INNER, TERRAIN_COLORS.pasture)

export function PastureHex({ className, size }: IconProps) {
	const h = iconSize(size ?? 80)
	const w = h * HEX_WIDTH_RATIO
	return (
		<svg width={w} height={h} viewBox={HEX_VIEW_BOX} className={className} aria-hidden>
			<path d={HEX_PATH} fill={TERRAIN_COLORS.pasture} />
			<g transform="translate(50,48)">
				<ellipse cx="0" cy="4" rx="20" ry="14" fill="#f5f5f0" />
				<ellipse cx="-8" cy="0" rx="8" ry="8" fill="#fff" />
				<ellipse cx="8" cy="0" rx="8" ry="8" fill="#fff" />
				<rect x="-4" y="-14" width="8" height="6" rx="2" fill="#3d3d30" />
			</g>
		</svg>
	)
}
