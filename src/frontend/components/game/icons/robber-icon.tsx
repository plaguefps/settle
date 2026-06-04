import { iconSize, type IconProps } from "./icon-props"

/** @deprecated Canvas uses {@link BOARD_ROBBER_URL}; kept for tests referencing SVG string. */
export const ROBBER_ICON_SVG = ""

/** UI for robber icon. */
export function RobberIcon({ className, size }: IconProps) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 40 48" className={className} aria-hidden>
			<path
				d="M12 42 L12 22 Q20 14 28 22 L28 42 Z"
				fill="#2a2a2a"
				stroke="#111"
				strokeWidth="0.8"
			/>
			<circle cx="20" cy="16" r="8" fill="#333" stroke="#111" strokeWidth="0.8" />
			<path d="M8 24 L4 28 L8 30 Z" fill="#2a2a2a" />
			<path d="M32 24 L36 28 L32 30 Z" fill="#2a2a2a" />
		</svg>
	)
}
