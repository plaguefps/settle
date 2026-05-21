import { iconSize, type IconProps } from "./icon-props"

export function CityIcon({
	className,
	size,
	color = "currentColor",
}: IconProps & { color?: string }) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 24 24" className={className} aria-hidden>
			<rect x="3" y="12" width="8" height="10" fill={color} stroke="#333" strokeWidth="1" />
			<rect x="13" y="8" width="8" height="14" fill={color} stroke="#333" strokeWidth="1" />
			<rect x="5" y="6" width="14" height="4" fill={color} />
		</svg>
	)
}
