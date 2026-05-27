import { GAME_HEX_STROKE } from "@/lib/game-theme"

/** Shared SVG defs injected once per hex markup string. */
export const SVG_DEFS = `<defs>
  <clipPath id="hexClip"><path d="M50 0 L87.5 21.65 L87.5 64.95 L50 86.6 L12.5 64.95 L12.5 21.65 Z"/></clipPath>
  <linearGradient id="hexBaseGrad" x1="50" y1="0" x2="50" y2="86.6" gradientUnits="userSpaceOnUse">
    <stop offset="0%" stop-color="var(--hex-light)"/>
    <stop offset="100%" stop-color="var(--hex-dark)"/>
  </linearGradient>
  <filter id="hexArtShadow" x="-20%" y="-20%" width="140%" height="140%">
    <feDropShadow dx="0" dy="1.5" stdDeviation="1.2" flood-color="#000" flood-opacity="0.35"/>
  </filter>
</defs>`

export function terrainGradientStops(light: string, dark: string): string {
	return `<style>:root{--hex-light:${light};--hex-dark:${dark}}</style>`
}

export const HEX_STROKE_ATTRS = `stroke="${GAME_HEX_STROKE}" stroke-width="1.2" stroke-linejoin="round"`
