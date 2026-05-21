import { iconSize, type IconProps } from "./icon-props"

export const ROBBER_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><circle cx="16" cy="10" r="6" fill="#333"/><rect x="10" y="16" width="12" height="12" rx="2" fill="#444"/><rect x="6" y="18" width="6" height="3" fill="#333"/><rect x="20" y="18" width="6" height="3" fill="#333"/></svg>`

export function RobberIcon({ className, size }: IconProps) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 32 32" className={className} aria-hidden>
			<circle cx="16" cy="10" r="6" fill="#333" />
			<rect x="10" y="16" width="12" height="12" rx="2" fill="#444" />
			<rect x="6" y="18" width="6" height="3" fill="#333" />
			<rect x="20" y="18" width="6" height="3" fill="#333" />
		</svg>
	)
}
