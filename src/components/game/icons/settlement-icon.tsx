import { lightenHex } from "@/lib/color-utils"
import { iconSize, type IconProps } from "./icon-props"

export function SettlementIcon({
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
					id="settlement-roof"
					x1="12"
					y1="4"
					x2="12"
					y2="20"
					gradientUnits="userSpaceOnUse"
				>
					<stop offset="0%" stopColor={light} />
					<stop offset="100%" stopColor={color} />
				</linearGradient>
			</defs>
			<path
				d="M4 20 L4 10 L12 4 L20 10 L20 20 Z"
				fill="url(#settlement-roof)"
				stroke="#2a1810"
				strokeWidth="1"
			/>
			<rect x="10" y="14" width="4" height="6" fill="#fff" opacity="0.35" />
		</svg>
	)
}
