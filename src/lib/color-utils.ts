/** Lighten a hex color for SVG gradients (amount 0–1). */
export function lightenHex(hex: string, amount = 0.22): string {
	const n = hex.replace("#", "")
	if (n.length !== 6) return hex
	const r = Math.min(255, parseInt(n.slice(0, 2), 16) + Math.round(255 * amount))
	const g = Math.min(255, parseInt(n.slice(2, 4), 16) + Math.round(255 * amount))
	const b = Math.min(255, parseInt(n.slice(4, 6), 16) + Math.round(255 * amount))
	return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`
}

export function darkenHex(hex: string, amount = 0.18): string {
	const n = hex.replace("#", "")
	if (n.length !== 6) return hex
	const r = Math.max(0, parseInt(n.slice(0, 2), 16) - Math.round(255 * amount))
	const g = Math.max(0, parseInt(n.slice(2, 4), 16) - Math.round(255 * amount))
	const b = Math.max(0, parseInt(n.slice(4, 6), 16) - Math.round(255 * amount))
	return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`
}

export function colorKey(color: string): string {
	return color.replace(/[^a-zA-Z0-9]/g, "") || "player"
}
