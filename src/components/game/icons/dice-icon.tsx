import { iconSize, type IconProps } from "./icon-props"

/** UI for dice icon. */
export function DiceIcon({ className, size }: IconProps) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 24 24" className={className} aria-hidden>
			<rect
				x="3"
				y="3"
				width="18"
				height="18"
				rx="3"
				fill="#fff"
				stroke="currentColor"
				strokeWidth="1.5"
			/>
			<circle cx="8" cy="8" r="1.5" fill="currentColor" />
			<circle cx="16" cy="16" r="1.5" fill="currentColor" />
			<circle cx="12" cy="12" r="1.5" fill="currentColor" />
		</svg>
	)
}
