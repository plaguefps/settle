import { iconSize, type IconProps } from "./icon-props"

/** UI for city icon. */
export function CityIcon({
	className,
	size,
	color = "currentColor",
}: IconProps & { color?: string }) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 72 64" className={className} aria-hidden>
			<ellipse cx="36" cy="58" rx="20" ry="6" fill="rgba(0,0,0,0.18)" />
			<path
				d="M8 52 L8 34 L20 22 L28 34 L28 52 Z"
				fill={color}
				stroke="#2a1810"
				strokeWidth="1.2"
			/>
			<path
				d="M28 52 L28 34 L36 18 L44 34 L44 52 Z"
				fill={color}
				stroke="#2a1810"
				strokeWidth="1.2"
			/>
			<path
				d="M44 52 L44 34 L52 26 L64 36 L64 52 Z"
				fill={color}
				stroke="#2a1810"
				strokeWidth="1.2"
			/>
		</svg>
	)
}
