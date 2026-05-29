import { iconSize, type IconProps } from "./icon-props"

export function GenericPortIcon({ className, size }: IconProps) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 80 96" className={className} aria-hidden>
			<path d="M8 72 L8 58 L40 42 L72 58 L72 72 Z" fill="#8b6914" stroke="#5c4030" />
			<path d="M40 12 Q58 32 40 50 Q22 32 40 12 Z" fill="#fff" stroke="#c8c0b4" />
			<text x="40" y="38" textAnchor="middle" fontSize="14" fontWeight="bold" fill="#5c3020">
				?
			</text>
			<text x="40" y="48" textAnchor="middle" fontSize="10" fontWeight="bold" fill="#5c3020">
				3:1
			</text>
		</svg>
	)
}
