import type { Terrain } from "@/game/types"
import { TERRAIN_COLORS } from "@/lib/game-theme"

function lighten(hex: string, amount = 0.15): string {
	const n = hex.replace("#", "")
	const r = Math.min(255, parseInt(n.slice(0, 2), 16) + Math.round(255 * amount))
	const g = Math.min(255, parseInt(n.slice(2, 4), 16) + Math.round(255 * amount))
	const b = Math.min(255, parseInt(n.slice(4, 6), 16) + Math.round(255 * amount))
	return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`
}

function darken(hex: string, amount = 0.12): string {
	const n = hex.replace("#", "")
	const r = Math.max(0, parseInt(n.slice(0, 2), 16) - Math.round(255 * amount))
	const g = Math.max(0, parseInt(n.slice(2, 4), 16) - Math.round(255 * amount))
	const b = Math.max(0, parseInt(n.slice(4, 6), 16) - Math.round(255 * amount))
	return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`
}

export function terrainGradientStyle(terrain: Terrain): string {
	const base = TERRAIN_COLORS[terrain]
	return `<style>:root{--hex-light:${lighten(base)};--hex-dark:${darken(base)}}</style>`
}

export function forestArt(): string {
	return `<g filter="url(#hexArtShadow)">
    <g transform="translate(50,44)">
      <ellipse cx="0" cy="10" rx="22" ry="8" fill="#0d3d20" opacity="0.5"/>
      <circle cx="-14" cy="2" r="11" fill="#0d4d28"/>
      <path d="M-14,-10 L-20,6 L-8,6 Z" fill="#1a6b3a"/>
      <path d="M-14,-10 L-8,-22 L-8,6 Z" fill="#2d8a4e"/>
      <circle cx="0" cy="0" r="12" fill="#0d4d28"/>
      <path d="M0,-12 L-6,8 L6,8 Z" fill="#1a6b3a"/>
      <path d="M0,-12 L0,-24 L6,8 Z" fill="#3da85e"/>
      <circle cx="14" cy="4" r="10" fill="#0d4d28"/>
      <path d="M14,-6 L8,10 L20,10 Z" fill="#2d8a4e"/>
      <path d="M14,-6 L18,-16 L20,10 Z" fill="#1a6b3a"/>
    </g>
  </g>`
}

export function hillsArt(): string {
	return `<g filter="url(#hexArtShadow)">
    <g transform="translate(50,46)">
      <path d="M-24,14 L-24,20 L24,20 L24,14 Z" fill="#5c2810" opacity="0.4"/>
      <rect x="-20" y="6" width="11" height="7" rx="1" fill="#8b3a18"/>
      <rect x="-6" y="2" width="12" height="7" rx="1" fill="#a84820"/>
      <rect x="10" y="6" width="11" height="7" rx="1" fill="#8b3a18"/>
      <rect x="-12" y="14" width="24" height="6" rx="1" fill="#6b2e12"/>
      <rect x="-4" y="-4" width="8" height="5" rx="1" fill="#c45c26" opacity="0.6"/>
    </g>
  </g>`
}

export function pastureArt(): string {
	return `<g filter="url(#hexArtShadow)">
    <g transform="translate(50,48)">
      <ellipse cx="0" cy="8" rx="22" ry="12" fill="#4a9e4a" opacity="0.35"/>
      <ellipse cx="0" cy="6" rx="18" ry="11" fill="#f0f0ea"/>
      <ellipse cx="-9" cy="2" rx="7" ry="7" fill="#fff"/>
      <ellipse cx="9" cy="2" rx="7" ry="7" fill="#fff"/>
      <ellipse cx="0" cy="4" rx="5" ry="5" fill="#f8f8f2"/>
      <rect x="-3" y="-16" width="6" height="8" rx="2" fill="#3d3d30"/>
      <circle cx="-5" cy="-12" r="1.5" fill="#2a2a22"/>
      <circle cx="5" cy="-12" r="1.5" fill="#2a2a22"/>
    </g>
  </g>`
}

export function fieldsArt(): string {
	return `<g filter="url(#hexArtShadow)">
    <g transform="translate(50,48)">
      <path d="M-22,16 L22,16 L22,20 L-22,20 Z" fill="#8b6910" opacity="0.5"/>
      <path d="M0,-20 Q5 -6 0 6 Q-5 -6 0 -20" fill="#d4aa18"/>
      <path d="M-16,-12 Q-11 2 -16 14 Q-21 2 -16 -12" fill="#e6b422"/>
      <path d="M16,-12 Q21 2 16 14 Q11 2 16 -12" fill="#e6b422"/>
      <path d="M-8,-8 Q-4 4 -8 14" fill="none" stroke="#c49a10" stroke-width="1" opacity="0.6"/>
      <path d="M8,-8 Q12 4 8 14" fill="none" stroke="#c49a10" stroke-width="1" opacity="0.6"/>
      <rect x="-3" y="10" width="6" height="10" fill="#8b6910"/>
    </g>
  </g>`
}

export function mountainsArt(): string {
	return `<g filter="url(#hexArtShadow)">
    <g transform="translate(50,50)">
      <ellipse cx="0" cy="14" rx="26" ry="7" fill="#3d4854" opacity="0.45"/>
      <path d="M-22,10 L-10,-18 L0,-2 L12,-22 L24,8 L0,12 Z" fill="#6b7b8c"/>
      <path d="M-12,8 L-2,-14 L8,-6 L16,-18 L20,6 L2,10 Z" fill="#9aacbc"/>
      <path d="M-6,4 L2,-10 L10,-4 L14,-12 L12,6 Z" fill="#c8d4e0"/>
      <path d="M-18,-4 L-14,-10 L-10,-6 Z" fill="#fff" opacity="0.85"/>
      <path d="M8,-16 L12,-20 L16,-14 Z" fill="#fff" opacity="0.75"/>
    </g>
  </g>`
}

export function desertArt(): string {
	return `<g filter="url(#hexArtShadow)">
    <g transform="translate(50,50)">
      <ellipse cx="0" cy="10" rx="26" ry="9" fill="#b89050" opacity="0.45"/>
      <ellipse cx="0" cy="8" rx="22" ry="8" fill="#d4a574"/>
      <path d="M-16,4 Q-8,-6 0,0 Q8,-6 16,4" fill="#c9a060" opacity="0.7"/>
      <path d="M-10,-2 L-6,-14 L-2,-6 Z" fill="#5a8a48" opacity="0.9"/>
      <path d="M6,-8 L10,-16 L14,-6 Z" fill="#4a7a3a"/>
      <circle cx="14" cy="-6" r="3.5" fill="#3d6b32"/>
    </g>
  </g>`
}

const TERRAIN_ART: Record<Terrain, () => string> = {
	forest: forestArt,
	hills: hillsArt,
	pasture: pastureArt,
	fields: fieldsArt,
	mountains: mountainsArt,
	desert: desertArt,
}

export function terrainInnerMarkup(terrain: Terrain): string {
	return TERRAIN_ART[terrain]()
}
