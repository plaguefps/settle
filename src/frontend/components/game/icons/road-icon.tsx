import { iconSize, type IconProps } from "./icon-props"

/** UI for road icon. */
export function RoadIcon({
	className,
	size,
	color = "currentColor",
}: IconProps & { color?: string }) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 24 24" className={className} aria-hidden>
			<line x1="4" y1="20" x2="20" y2="4" stroke={color} strokeWidth="5" strokeLinecap="round" />
		</svg>
	)
}
