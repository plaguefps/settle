import type { Resource } from "@/game/types"

const SAIL_TEXT = "#5c3020"
const SAIL_STROKE = "#c8c0b4"

/** Sail-focused viewBox; docks are drawn on the canvas. */
const VIEW_W = 56
const VIEW_H = 68
const CX = VIEW_W / 2

function sailResourceIcon(resource: Resource): string {
	switch (resource) {
		case "grain":
			return `<g fill="${SAIL_TEXT}">
        <path d="M${CX} 18 L${CX + 3} 30 L${CX - 3} 30 Z"/>
        <path d="M${CX - 8} 22 L${CX - 5} 34 L${CX - 11} 34 Z"/>
        <path d="M${CX + 8} 22 L${CX + 11} 34 L${CX + 5} 34 Z"/>
        <rect x="${CX - 2}" y="32" width="4" height="7" rx="0.5"/>
      </g>`
		case "lumber":
			return `<path d="M${CX} 14 L${CX - 9} 36 L${CX} 30 L${CX + 9} 36 Z" fill="${SAIL_TEXT}"/>`
		case "brick":
			return `<g fill="${SAIL_TEXT}">
        <rect x="${CX - 11}" y="20" width="9" height="5" rx="0.5"/>
        <rect x="${CX + 2}" y="20" width="9" height="5" rx="0.5"/>
        <rect x="${CX - 5}" y="28" width="9" height="5" rx="0.5"/>
      </g>`
		case "wool":
			return `<ellipse cx="${CX}" cy="26" rx="10" ry="7" fill="${SAIL_TEXT}"/>`
		case "ore":
			return `<path d="M${CX - 10} 36 L${CX} 16 L${CX + 10} 36 Z" fill="${SAIL_TEXT}"/>`
	}
}

function portSvgBody(sailMarkup: string, ratio: string): string {
	const sailBottom = 52
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW_W} ${VIEW_H}">
  <defs>
    <linearGradient id="sailGrad" x1="${CX}" y1="12" x2="${CX}" y2="${sailBottom}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#fffef8"/>
      <stop offset="100%" stop-color="#e8e4dc"/>
    </linearGradient>
  </defs>
  <path d="M${CX} 10 L${CX} ${sailBottom}" stroke="#5c4030" stroke-width="1.5" stroke-linecap="round"/>
  <path d="M${CX} 12 Q${CX + 20} 34 ${CX} ${sailBottom - 2} Q${CX - 20} 34 ${CX} 12 Z" fill="url(#sailGrad)" stroke="${SAIL_STROKE}" stroke-width="1.2"/>
  ${sailMarkup}
  <text x="${CX}" y="44" text-anchor="middle" font-size="13" font-weight="bold" fill="${SAIL_TEXT}" font-family="Georgia, serif">${ratio}</text>
  <ellipse cx="${CX}" cy="${VIEW_H - 8}" rx="10" ry="3" fill="#b8d4e8" opacity="0.75"/>
  <path d="M${CX - 11} ${VIEW_H - 8} Q${CX} ${VIEW_H - 2} ${CX + 11} ${VIEW_H - 8} Q${CX + 8} ${VIEW_H - 11} ${CX} ${VIEW_H - 11} Q${CX - 8} ${VIEW_H - 11} ${CX - 11} ${VIEW_H - 8} Z" fill="#c49a6c" stroke="#7a5230" stroke-width="0.8"/>
  <path d="M${CX - 3} 8 L${CX} 5 L${CX + 3} 8 Z" fill="#fff" stroke="#ccc"/>
</svg>`
}

/** Harbor graphic for a 3:1 port (question mark on the sail). */
export function genericPortSvg(): string {
	const sail = `<text x="${CX}" y="36" text-anchor="middle" font-size="18" font-weight="bold" fill="${SAIL_TEXT}" font-family="Georgia, serif">?</text>`
	return portSvgBody(sail, "3:1")
}

/** Harbor graphic for a 2:1 resource port. */
export function specialPortSvg(resource: Resource): string {
	const sail = sailResourceIcon(resource)
	return portSvgBody(sail, "2:1")
}

export function portSvgKey(type: "generic_3" | "special_2", resource: Resource | null): string {
	return type === "generic_3" ? "generic_3" : `special_2:${resource ?? "unknown"}`
}

export function portSvgForType(type: "generic_3" | "special_2", resource: Resource | null): string {
	return type === "generic_3" ? genericPortSvg() : specialPortSvg(resource!)
}

export const PORT_SVG_VIEW_WIDTH = VIEW_W
export const PORT_SVG_VIEW_HEIGHT = VIEW_H

/** Screen width of the harbor boat at placement scale 1 (px). */
export const PORT_BOAT_SCREEN_WIDTH = 44
