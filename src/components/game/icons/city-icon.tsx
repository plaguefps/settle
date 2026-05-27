import { lightenHex } from "@/lib/color-utils"
import { iconSize, type IconProps } from "./icon-props"

export function CityIcon({
	className,
	size,
	color = "currentColor",
}: IconProps & { color?: string }) {
	const s = iconSize(size)
	const light = lightenHex(color.startsWith("#") ? color : "#888888")

	return (
		<svg width={s} height={s} viewBox="0 0 24 24" className={className} aria-hidden>
			<defs>
				<linearGradient
					id="city-roof"
					x1="12"
					y1="3"
					x2="12"
					y2="20"
					gradientUnits="userSpaceOnUse"
				>
					<stop offset="0%" stopColor={light} />
					<stop offset="100%" stopColor={color} />
				</linearGradient>
			</defs>
			<path
				d="M2 20 L2 11 L7 5 L12 11 L12 20 Z"
				fill="url(#city-roof)"
				stroke="#2a1810"
				strokeWidth="1"
			/>
			<path
				d="M12 20 L12 11 L17 3 L22 10 L22 20 Z"
				fill="url(#city-roof)"
				stroke="#2a1810"
				strokeWidth="1"
			/>
			<rect x="4" y="14" width="3" height="6" fill="#fff" opacity="0.35" />
			<rect x="15" y="14" width="3" height="6" fill="#fff" opacity="0.35" />
		</svg>
	)
}
