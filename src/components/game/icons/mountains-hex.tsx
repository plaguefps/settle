import { TERRAIN_COLORS } from "@/lib/game-theme"
import { hexSvgWrapper, HEX_PATH, HEX_VIEW_BOX, HEX_WIDTH_RATIO } from "./hex-path"
import { iconSize, type IconProps } from "./icon-props"

const INNER = `<g transform="translate(50,50)"><ellipse cx="0" cy="12" rx="28" ry="8" fill="#4a5568"/><path d="M-20,8 L-8,-16 L0,-4 L12,-20 L22,4 L0,10 Z" fill="#8b9aab"/><path d="M-10,4 L0,-12 L14,-8 L18,2 L4,8 Z" fill="#a8b8c8"/></g>`

export const MOUNTAINS_HEX_SVG = hexSvgWrapper(INNER, TERRAIN_COLORS.mountains)

export function MountainsHex({ className, size }: IconProps) {
	const h = iconSize(size ?? 80)
	const w = h * HEX_WIDTH_RATIO
	return (
		<svg width={w} height={h} viewBox={HEX_VIEW_BOX} className={className} aria-hidden>
			<path d={HEX_PATH} fill={TERRAIN_COLORS.mountains} />
			<g transform="translate(50,50)">
				<ellipse cx="0" cy="12" rx="28" ry="8" fill="#4a5568" />
				<path d="M-20,8 L-8,-16 L0,-4 L12,-20 L22,4 L0,10 Z" fill="#8b9aab" />
				<path d="M-10,4 L0,-12 L14,-8 L18,2 L4,8 Z" fill="#a8b8c8" />
			</g>
		</svg>
	)
}
