export const ROBBER_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="40" viewBox="0 0 36 40">
  <defs>
    <linearGradient id="robberBody" x1="18" y1="14" x2="18" y2="38" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#4a4a4a"/>
      <stop offset="100%" stop-color="#1a1a1a"/>
    </linearGradient>
    <filter id="robberShadow" x="-20%" y="-10%" width="140%" height="130%">
      <feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="#000" flood-opacity="0.5"/>
    </filter>
  </defs>
  <g filter="url(#robberShadow)">
    <ellipse cx="18" cy="36" rx="10" ry="3" fill="#000" opacity="0.25"/>
    <circle cx="18" cy="11" r="7" fill="url(#robberBody)" stroke="#0d0d0d" stroke-width="1"/>
    <path d="M11 18 L11 34 Q18 38 25 34 L25 18 Q18 16 11 18 Z" fill="url(#robberBody)" stroke="#0d0d0d" stroke-width="1"/>
    <path d="M8 20 L5 26 L10 24 Z" fill="#2a2a2a" stroke="#0d0d0d" stroke-width="0.8"/>
    <path d="M28 20 L31 26 L26 24 Z" fill="#2a2a2a" stroke="#0d0d0d" stroke-width="0.8"/>
    <circle cx="15" cy="10" r="1.2" fill="#666"/>
    <circle cx="21" cy="10" r="1.2" fill="#666"/>
  </g>
</svg>`

import { iconSize, type IconProps } from "./icon-props"

export function RobberIcon({ className, size }: IconProps) {
	const s = iconSize(size ?? 32)
	const src = `data:image/svg+xml,${encodeURIComponent(ROBBER_ICON_SVG)}`
	return <img src={src} width={s} height={s * (40 / 36)} className={className} alt="" aria-hidden />
}
