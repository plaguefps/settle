import { iconSize, type IconProps } from "./icon-props"

export function OreIcon({ className, size }: IconProps) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 24 24" className={className} aria-hidden>
			<rect width="24" height="24" rx="4" fill="#6b7b8c" />
			<ellipse cx="12" cy="16" rx="8" ry="4" fill="#4a5568" />
			<path d="M8 14 L10 8 L14 10 L16 6 L18 12 L12 14 Z" fill="#8b9aab" />
			<path d="M6 12 L9 7 L12 9 L15 5 L17 11 Z" fill="#a8b8c8" />
		</svg>
	)
}
