/** Pseudo-3D piece SVGs for canvas (and matching React icons). */

function darken(hex: string, amount: number): string {
	const n = hex.replace("#", "")
	const r = Math.max(0, parseInt(n.slice(0, 2), 16) - amount)
	const g = Math.max(0, parseInt(n.slice(2, 4), 16) - amount)
	const b = Math.max(0, parseInt(n.slice(4, 6), 16) - amount)
	return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`
}

/** Settlement piece svg. */
export function settlementPieceSvg(color: string): string {
	const wall = darken(color, 25)
	const roofDark = "#7a4a28"
	const roofLight = "#a06432"
	return `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <ellipse cx="32" cy="56" rx="14" ry="4.5" fill="rgba(0,0,0,0.22)"/>
  <path d="M14 48 L14 34 L32 20 L50 34 L50 48 Z" fill="${wall}" stroke="#2a1810" stroke-width="1.2"/>
  <path d="M14 34 L32 20 L32 48 L14 48 Z" fill="${color}" stroke="#2a1810" stroke-width="1"/>
  <path d="M32 20 L50 34 L32 48 Z" fill="${wall}" opacity="0.95"/>
  <path d="M16 34 L32 18 L48 34 L32 30 Z" fill="${roofDark}" stroke="#4a3018" stroke-width="0.8"/>
  <path d="M32 18 L48 34 L32 30 Z" fill="${roofLight}"/>
  <rect x="36" y="22" width="5" height="9" fill="#5c4030" stroke="#3d2817" stroke-width="0.6"/>
  <rect x="27" y="38" width="10" height="10" rx="0.5" fill="#3d2817"/>
  <rect x="29" y="40" width="3" height="4" fill="#87ceeb" opacity="0.55"/>
  <rect x="20" y="40" width="5" height="5" rx="0.5" fill="#87ceeb" opacity="0.45"/>
</svg>`
}

/** City piece svg. */
export function cityPieceSvg(color: string): string {
	const wall = darken(color, 25)
	const roofDark = "#7a4a28"
	const roofLight = "#a06432"
	return `<svg xmlns="http://www.w3.org/2000/svg" width="72" height="64" viewBox="0 0 72 64">
  <ellipse cx="36" cy="58" rx="18" ry="5" fill="rgba(0,0,0,0.24)"/>
  <path d="M6 50 L6 36 L18 26 L30 36 L30 50 Z" fill="${wall}" stroke="#2a1810" stroke-width="1.2"/>
  <path d="M6 36 L18 26 L18 50 L6 50 Z" fill="${color}"/>
  <path d="M26 50 L26 34 L36 20 L46 34 L46 50 Z" fill="${color}" stroke="#2a1810" stroke-width="1.2"/>
  <path d="M46 50 L46 32 L58 24 L66 32 L66 50 Z" fill="${wall}" stroke="#2a1810" stroke-width="1.2"/>
  <path d="M46 32 L58 24 L58 50 L46 50 Z" fill="${color}" opacity="0.92"/>
  <path d="M8 36 L18 24 L28 36 L18 32 Z" fill="${roofDark}" stroke="#4a3018" stroke-width="0.7"/>
  <path d="M28 34 L36 18 L44 34 L36 30 Z" fill="${roofDark}"/>
  <path d="M36 18 L44 34 L36 30 Z" fill="${roofLight}"/>
  <path d="M48 32 L58 22 L66 32 L58 28 Z" fill="${roofLight}" stroke="#4a3018" stroke-width="0.7"/>
  <rect x="52" y="26" width="4" height="8" fill="#5c4030"/>
  <rect x="30" y="40" width="8" height="10" fill="#3d2817"/>
  <rect x="14" y="40" width="5" height="6" fill="#3d2817" opacity="0.8"/>
  <rect x="54" y="40" width="5" height="6" fill="#3d2817" opacity="0.8"/>
</svg>`
}

/** Road segment svg. */
export function roadSegmentSvg(color: string): string {
	const edge = darken(color, 35)
	return `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="10" viewBox="0 0 100 10">
  <defs>
    <linearGradient id="rg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${color}"/>
      <stop offset="100%" stop-color="${edge}"/>
    </linearGradient>
  </defs>
  <rect x="1" y="3" width="98" height="5" rx="2.5" fill="rgba(0,0,0,0.18)"/>
  <rect x="0" y="2" width="100" height="6" rx="3" fill="url(#rg)" stroke="#3d2817" stroke-width="0.6"/>
  <line x1="6" y1="5" x2="94" y2="5" stroke="rgba(255,255,255,0.22)" stroke-width="0.6"/>
</svg>`
}
