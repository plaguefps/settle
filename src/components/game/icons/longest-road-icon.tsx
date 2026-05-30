import { iconSize, type IconProps } from "./icon-props"

/** UI for longest road icon. */
export function LongestRoadIcon({ className, size }: IconProps) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 24 24" className={className} aria-hidden>
			<line x1="2" y1="18" x2="8" y2="12" stroke="#c45c26" strokeWidth="3" strokeLinecap="round" />
			<line x1="8" y1="12" x2="14" y2="18" stroke="#c45c26" strokeWidth="3" strokeLinecap="round" />
			<line x1="14" y1="18" x2="22" y2="8" stroke="#c45c26" strokeWidth="3" strokeLinecap="round" />
		</svg>
	)
}
