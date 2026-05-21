import { iconSize, type IconProps } from "./icon-props"

export function WoolIcon({ className, size }: IconProps) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 24 24" className={className} aria-hidden>
			<rect width="24" height="24" rx="4" fill="#5cb85c" />
			<ellipse cx="12" cy="14" rx="7" ry="6" fill="#f5f5f0" />
			<ellipse cx="9" cy="12" rx="3" ry="3" fill="#fff" />
			<ellipse cx="15" cy="12" rx="3" ry="3" fill="#fff" />
			<circle cx="8" cy="10" r="2" fill="#f5f5f0" />
			<circle cx="16" cy="10" r="2" fill="#f5f5f0" />
			<rect x="10" y="6" width="4" height="3" rx="1" fill="#3d3d30" />
		</svg>
	)
}
