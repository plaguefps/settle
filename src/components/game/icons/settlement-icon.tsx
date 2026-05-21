import { iconSize, type IconProps } from "./icon-props"

export function SettlementIcon({
	className,
	size,
	color = "currentColor",
}: IconProps & { color?: string }) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 24 24" className={className} aria-hidden>
			<path d="M4 20 L4 10 L12 4 L20 10 L20 20 Z" fill={color} stroke="#333" strokeWidth="1" />
			<rect x="10" y="14" width="4" height="6" fill="#fff" opacity="0.3" />
		</svg>
	)
}
