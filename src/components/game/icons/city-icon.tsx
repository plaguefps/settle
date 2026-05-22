import { iconSize, type IconProps } from "./icon-props"

export function CityIcon({
	className,
	size,
	color = "currentColor",
}: IconProps & { color?: string }) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 24 24" className={className} aria-hidden>
			<path d="M2 20 L2 11 L7 5 L12 11 L12 20 Z" fill={color} stroke="#333" strokeWidth="1" />
			<path d="M12 20 L12 11 L17 3 L22 10 L22 20 Z" fill={color} stroke="#333" strokeWidth="1" />
			<rect x="4" y="14" width="3" height="6" fill="#fff" opacity="0.3" />
			<rect x="15" y="14" width="3" height="6" fill="#fff" opacity="0.3" />
		</svg>
	)
}
