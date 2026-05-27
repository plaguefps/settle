import type { DevCardType } from "@/game/types"
import { iconSize, type IconProps } from "./icon-props"

const CARD_W = 24
const CARD_H = 32

function cardFrame(accent: string, body: string): string {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_W}" height="${CARD_H}" viewBox="0 0 24 32">
  <defs>
    <linearGradient id="cardBg" x1="12" y1="2" x2="12" y2="30" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#f8f4ec"/>
      <stop offset="100%" stop-color="#e8dcc8"/>
    </linearGradient>
  </defs>
  <rect x="1" y="1" width="22" height="30" rx="2" fill="url(#cardBg)" stroke="${accent}" stroke-width="1.5"/>
  ${body}
</svg>`
}

const DEV_CARD_SVGS: Record<DevCardType, string> = {
	knight: cardFrame(
		"#6b4fa0",
		`<path d="M12 8 L8 18 L12 16 L16 18 Z" fill="#4a3570"/><rect x="10" y="16" width="4" height="8" fill="#5c4030"/>`,
	),
	road_building: cardFrame(
		"#2d6b4a",
		`<line x1="6" y1="22" x2="18" y2="10" stroke="#1a4d30" stroke-width="4" stroke-linecap="round"/><line x1="6" y1="22" x2="18" y2="10" stroke="#3d9a62" stroke-width="2.5" stroke-linecap="round"/>`,
	),
	year_of_plenty: cardFrame(
		"#b8860b",
		`<circle cx="9" cy="16" r="4" fill="#d4aa18"/><circle cx="15" cy="16" r="4" fill="#e6b422"/>`,
	),
	monopoly: cardFrame(
		"#8b2942",
		`<rect x="7" y="12" width="10" height="8" rx="1" fill="#5c1828"/><text x="12" y="18" text-anchor="middle" font-size="7" font-weight="700" fill="#f8e8c8">$</text>`,
	),
	victory_point: cardFrame(
		"#1e5a8a",
		`<path d="M12 10 L14 16 L20 16 L15 19 L17 25 L12 21 L7 25 L9 19 L4 16 L10 16 Z" fill="#d4aa18" stroke="#8b6910" stroke-width="0.8"/>`,
	),
}

export function devCardIconSvg(type: DevCardType): string {
	return DEV_CARD_SVGS[type]
}

type DevCardTypeIconProps = IconProps & {
	type: DevCardType
}

export function DevCardTypeIcon({ type, className, size }: DevCardTypeIconProps) {
	const s = iconSize(size ?? 40)
	const w = (s * CARD_W) / CARD_H
	const src = `data:image/svg+xml,${encodeURIComponent(DEV_CARD_SVGS[type])}`
	return <img src={src} width={w} height={s} className={className} alt="" aria-hidden />
}
