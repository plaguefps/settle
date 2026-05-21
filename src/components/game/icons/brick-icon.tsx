import { iconSize, type IconProps } from "./icon-props"

export function BrickIcon({ className, size }: IconProps) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 24 24" className={className} aria-hidden>
			<rect width="24" height="24" rx="4" fill="#c45c26" />
			<rect x="4" y="6" width="7" height="4" rx="1" fill="#8b3a18" />
			<rect x="13" y="6" width="7" height="4" rx="1" fill="#a84820" />
			<rect x="4" y="12" width="7" height="4" rx="1" fill="#a84820" />
			<rect x="13" y="12" width="7" height="4" rx="1" fill="#8b3a18" />
			<rect x="8" y="18" width="8" height="4" rx="1" fill="#6b2e12" />
		</svg>
	)
}
