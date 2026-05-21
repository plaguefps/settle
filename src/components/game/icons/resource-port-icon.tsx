import { iconSize, type IconProps } from "./icon-props"

export function ResourcePortIcon({ className, size }: IconProps) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 24 24" className={className} aria-hidden>
			<path d="M4 18 L12 6 L20 18 Z" fill="#5a8ab0" />
			<text x="12" y="16" textAnchor="middle" fontSize="6" fill="#fff" fontWeight="bold">
				2:1
			</text>
		</svg>
	)
}
