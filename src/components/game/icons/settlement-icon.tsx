import { iconSize, type IconProps } from "./icon-props"

export function SettlementIcon({
	className,
	size,
	color = "currentColor",
}: IconProps & { color?: string }) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 64 64" className={className} aria-hidden>
			<ellipse cx="32" cy="56" rx="16" ry="5" fill="rgba(0,0,0,0.15)" />
			<path
				d="M18 50 L18 30 L32 16 L46 30 L46 50 Z"
				fill={color}
				stroke="#2a1810"
				strokeWidth="1.2"
			/>
			<path d="M24 18 L32 12 L40 18 L32 22 Z" fill="#f5e6c8" stroke="#8b7355" strokeWidth="0.8" />
			<rect x="28" y="38" width="8" height="12" rx="1" fill="#3d2817" opacity="0.85" />
		</svg>
	)
}
