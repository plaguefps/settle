import { iconSize, type IconProps } from "./icon-props"

export function LumberIcon({ className, size }: IconProps) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 24 24" className={className} aria-hidden>
			<rect width="24" height="24" rx="4" fill="#1a6b3a" />
			<path d="M12 4 L8 18 L12 15 L16 18 Z" fill="#0d4d28" />
			<path d="M12 4 L10 14 L12 12 L14 14 Z" fill="#2d8a4e" />
			<rect x="11" y="14" width="2" height="6" fill="#5c3d1e" />
		</svg>
	)
}
