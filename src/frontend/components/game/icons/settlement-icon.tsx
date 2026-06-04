import { iconSize, type IconProps } from "./icon-props"

/** UI for settlement icon. */
export function SettlementIcon({
	className,
	size,
	color = "currentColor",
}: IconProps & { color?: string }) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 64 64" className={className} aria-hidden>
			<ellipse cx="32" cy="56" rx="14" ry="4.5" fill="rgba(0,0,0,0.15)" />
			<path
				d="M14 48 L14 34 L32 20 L50 34 L50 48 Z"
				fill={color}
				stroke="#2a1810"
				strokeWidth="1.2"
			/>
			<path d="M16 34 L32 18 L48 34 L32 30 Z" fill="#7a4a28" stroke="#4a3018" strokeWidth="0.8" />
			<path d="M32 18 L48 34 L32 30 Z" fill="#a06432" />
			<rect x="27" y="38" width="10" height="10" fill="#3d2817" />
		</svg>
	)
}
