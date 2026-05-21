import { TERRAIN_COLORS } from "@/lib/game-theme"
import { hexSvgWrapper, HEX_PATH, HEX_VIEW_BOX, HEX_WIDTH_RATIO } from "./hex-path"
import { iconSize, type IconProps } from "./icon-props"

const INNER = `<g transform="translate(50,43)"><circle cx="0" cy="-8" r="14" fill="#0d4d28"/><path d="M0,-22 L-8,0 L0,-6 L8,0 Z" fill="#1a6b3a"/><path d="M-12,-4 L-18,8 L-10,4 Z" fill="#2d8a4e"/><path d="M12,-4 L18,8 L10,4 Z" fill="#2d8a4e"/></g>`

export const FOREST_HEX_SVG = hexSvgWrapper(INNER, TERRAIN_COLORS.forest)

export function ForestHex({ className, size }: IconProps) {
	const h = iconSize(size ?? 80)
	const w = h * HEX_WIDTH_RATIO
	return (
		<svg width={w} height={h} viewBox={HEX_VIEW_BOX} className={className} aria-hidden>
			<path d={HEX_PATH} fill={TERRAIN_COLORS.forest} />
			<g transform="translate(50,43)">
				<circle cx="0" cy="-8" r="14" fill="#0d4d28" />
				<path d="M0,-22 L-8,0 L0,-6 L8,0 Z" fill="#1a6b3a" />
				<path d="M-12,-4 L-18,8 L-10,4 Z" fill="#2d8a4e" />
				<path d="M12,-4 L18,8 L10,4 Z" fill="#2d8a4e" />
			</g>
		</svg>
	)
}
