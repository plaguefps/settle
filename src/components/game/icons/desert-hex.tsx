import { TERRAIN_COLORS } from "@/lib/game-theme"
import { hexSvgWrapper, HEX_PATH } from "./hex-path"
import { iconSize, type IconProps } from "./icon-props"

const INNER = `<g transform="translate(50,50)"><ellipse cx="0" cy="8" rx="24" ry="10" fill="#c9a060"/><path d="M-8,-4 L-4,-14 L0,-8 L4,-16 L8,-6 Z" fill="#2d6b2d"/><circle cx="12" cy="-8" r="3" fill="#2d6b2d"/></g>`

export const DESERT_HEX_SVG = hexSvgWrapper(INNER, TERRAIN_COLORS.desert)

export function DesertHex({ className, size }: IconProps) {
	const s = iconSize(size ?? 80)
	const h = (s * 86.6) / 100
	return (
		<svg width={s} height={h} viewBox="0 0 100 86.6" className={className} aria-hidden>
			<path d={HEX_PATH} fill={TERRAIN_COLORS.desert} stroke="#2a3a4a" strokeWidth="2" />
			<g transform="translate(50,50)">
				<ellipse cx="0" cy="8" rx="24" ry="10" fill="#c9a060" />
				<path d="M-8,-4 L-4,-14 L0,-8 L4,-16 L8,-6 Z" fill="#2d6b2d" />
				<circle cx="12" cy="-8" r="3" fill="#2d6b2d" />
			</g>
		</svg>
	)
}
