import { TERRAIN_COLORS } from "@/lib/game-theme"
import { hexSvgWrapper, HEX_PATH } from "./hex-path"
import { iconSize, type IconProps } from "./icon-props"

const INNER = `<g transform="translate(50,48)"><ellipse cx="0" cy="4" rx="20" ry="14" fill="#f5f5f0"/><ellipse cx="-8" cy="0" rx="8" ry="8" fill="#fff"/><ellipse cx="8" cy="0" rx="8" ry="8" fill="#fff"/><rect x="-4" y="-14" width="8" height="6" rx="2" fill="#3d3d30"/></g>`

export const PASTURE_HEX_SVG = hexSvgWrapper(INNER, TERRAIN_COLORS.pasture)

export function PastureHex({ className, size }: IconProps) {
	const s = iconSize(size ?? 80)
	const h = (s * 86.6) / 100
	return (
		<svg width={s} height={h} viewBox="0 0 100 86.6" className={className} aria-hidden>
			<path d={HEX_PATH} fill={TERRAIN_COLORS.pasture} stroke="#2a3a4a" strokeWidth="2" />
			<g transform="translate(50,48)">
				<ellipse cx="0" cy="4" rx="20" ry="14" fill="#f5f5f0" />
				<ellipse cx="-8" cy="0" rx="8" ry="8" fill="#fff" />
				<ellipse cx="8" cy="0" rx="8" ry="8" fill="#fff" />
				<rect x="-4" y="-14" width="8" height="6" rx="2" fill="#3d3d30" />
			</g>
		</svg>
	)
}
