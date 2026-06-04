import { iconSize, type IconProps } from "./icon-props"

/** UI for generic port icon. */
export function GenericPortIcon({ className, size }: IconProps) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 32 32" className={className} aria-hidden>
			<circle cx="16" cy="14" r="10" fill="#fffef8" stroke="#5c4030" strokeWidth="1.2" />
			<text x="16" y="12" textAnchor="middle" fontSize="8" fontWeight="bold" fill="#5c3020">
				?
			</text>
			<text x="16" y="18" textAnchor="middle" fontSize="6" fontWeight="bold" fill="#3d2817">
				3:1
			</text>
			<line x1="16" y1="24" x2="16" y2="28" stroke="#5c4030" strokeWidth="1.5" />
		</svg>
	)
}
