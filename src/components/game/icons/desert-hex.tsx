import { TERRAIN_COLORS } from "@/lib/game-theme"
import { hexSvgWrapper, HEX_PATH, HEX_VIEW_BOX, HEX_WIDTH_RATIO } from "./hex-path"
import { iconSize, type IconProps } from "./icon-props"

const INNER = `<g transform="translate(50,50)"><ellipse cx="0" cy="8" rx="24" ry="10" fill="#c9a060"/><path d="M-8,-4 L-4,-14 L0,-8 L4,-16 L8,-6 Z" fill="#2d6b2d"/><circle cx="12" cy="-8" r="3" fill="#2d6b2d"/></g>`

export const DESERT_HEX_SVG = hexSvgWrapper(INNER, TERRAIN_COLORS.desert)

export function DesertHex({ className, size }: IconProps) {
	const h = iconSize(size ?? 80)
	const w = h * HEX_WIDTH_RATIO
	return (
		<svg width={w} height={h} viewBox={HEX_VIEW_BOX} className={className} aria-hidden>
			<path d={HEX_PATH} fill={TERRAIN_COLORS.desert} />
			<g transform="translate(50,50)">
				<ellipse cx="0" cy="8" rx="24" ry="10" fill="#c9a060" />
				<path d="M-8,-4 L-4,-14 L0,-8 L4,-16 L8,-6 Z" fill="#2d6b2d" />
				<circle cx="12" cy="-8" r="3" fill="#2d6b2d" />
			</g>
		</svg>
	)
}
