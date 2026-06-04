import { iconSize, type IconProps } from "./icon-props"

/** UI for largest army icon. */
export function LargestArmyIcon({ className, size }: IconProps) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 24 24" className={className} aria-hidden>
			<path d="M8 20 L8 10 L12 6 L16 10 L16 20 Z" fill="#4a5568" />
			<path d="M4 14 L6 10 L8 14 Z" fill="#6b7b8c" />
			<path d="M16 14 L18 10 L20 14 Z" fill="#6b7b8c" />
		</svg>
	)
}
