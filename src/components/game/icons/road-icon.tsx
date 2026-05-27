import { iconSize, type IconProps } from "./icon-props"

export function RoadIcon({
	className,
	size,
	color = "currentColor",
}: IconProps & { color?: string }) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 24 24" className={className} aria-hidden>
			<line
				x1="4"
				y1="20"
				x2="20"
				y2="4"
				stroke="rgba(0,0,0,0.35)"
				strokeWidth="7"
				strokeLinecap="round"
			/>
			<line x1="4" y1="20" x2="20" y2="4" stroke={color} strokeWidth="5" strokeLinecap="round" />
			<line
				x1="4"
				y1="20"
				x2="20"
				y2="4"
				stroke="rgba(255,255,255,0.2)"
				strokeWidth="1.5"
				strokeLinecap="round"
			/>
		</svg>
	)
}
