import { iconSize, type IconProps } from "./icon-props"

/** UI for dev card icon. */
export function DevCardIcon({ className, size }: IconProps) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 24 24" className={className} aria-hidden>
			<rect
				x="3"
				y="2"
				width="18"
				height="20"
				rx="2"
				fill="#6b4fa0"
				stroke="#4a3570"
				strokeWidth="1"
			/>
			<circle cx="12" cy="12" r="5" fill="none" stroke="#fff" strokeWidth="2" />
			<path d="M12 9 L12 15 M9 12 L15 12" stroke="#fff" strokeWidth="2" />
		</svg>
	)
}
