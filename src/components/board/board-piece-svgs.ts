/** Pseudo-3D piece SVGs for canvas (and matching React icons). */

function darken(hex: string, amount: number): string {
	const n = hex.replace("#", "")
	const r = Math.max(0, parseInt(n.slice(0, 2), 16) - amount)
	const g = Math.max(0, parseInt(n.slice(2, 4), 16) - amount)
	const b = Math.max(0, parseInt(n.slice(4, 6), 16) - amount)
	return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`
}

export function settlementPieceSvg(color: string): string {
	const shadow = darken(color, 40)
	const highlight = color
	return `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <ellipse cx="32" cy="56" rx="16" ry="5" fill="rgba(0,0,0,0.22)"/>
  <path d="M18 50 L18 30 L32 16 L46 30 L46 50 Z" fill="${shadow}" stroke="#2a1810" stroke-width="1.2"/>
  <path d="M18 50 L18 30 L32 16 L32 50 Z" fill="${highlight}" opacity="0.92"/>
  <path d="M32 16 L46 30 L46 50 L32 50 Z" fill="${color}" stroke="#2a1810" stroke-width="1.2"/>
  <path d="M24 18 L32 12 L40 18 L32 22 Z" fill="#f5e6c8" stroke="#8b7355" stroke-width="0.8"/>
  <rect x="28" y="38" width="8" height="12" rx="1" fill="#3d2817" opacity="0.85"/>
  <rect x="29" y="39" width="3" height="5" fill="#87ceeb" opacity="0.5"/>
</svg>`
}

export function cityPieceSvg(color: string): string {
	const shadow = darken(color, 40)
	return `<svg xmlns="http://www.w3.org/2000/svg" width="72" height="64" viewBox="0 0 72 64">
  <ellipse cx="36" cy="58" rx="20" ry="6" fill="rgba(0,0,0,0.24)"/>
  <path d="M8 52 L8 34 L20 22 L28 34 L28 52 Z" fill="${shadow}" stroke="#2a1810" stroke-width="1.2"/>
  <path d="M8 52 L8 34 L20 22 L20 52 Z" fill="${color}" opacity="0.9"/>
  <path d="M28 52 L28 34 L36 18 L44 34 L44 52 Z" fill="${color}" stroke="#2a1810" stroke-width="1.2"/>
  <path d="M36 18 L52 30 L52 52 L44 52 L44 34 L36 34 Z" fill="${shadow}" stroke="#2a1810" stroke-width="1.2"/>
  <path d="M44 52 L44 34 L52 26 L64 36 L64 52 Z" fill="${color}" stroke="#2a1810" stroke-width="1.2"/>
  <path d="M14 24 L20 18 L26 24 L20 28 Z" fill="#f5e6c8" stroke="#8b7355" stroke-width="0.7"/>
  <path d="M38 14 L44 8 L50 14 L44 18 Z" fill="#f5e6c8" stroke="#8b7355" stroke-width="0.7"/>
  <rect x="16" y="40" width="5" height="10" rx="0.8" fill="#3d2817" opacity="0.8"/>
  <rect x="46" y="40" width="5" height="10" rx="0.8" fill="#3d2817" opacity="0.8"/>
</svg>`
}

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
