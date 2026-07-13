import { iconSize, type IconProps } from "./icon-props"

/** UI for knight icon. */
export function KnightIcon({
	className,
	size,
	color = "currentColor",
}: IconProps & { color?: string }) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 24 24" className={className} aria-hidden>
			<path d="M6 20 L6 8 L12 4 L18 8 L18 20 Z" fill={color} />
			<path d="M10 12 L14 12 L13 8 L11 8 Z" fill="#fff" />
		</svg>
	)
}
