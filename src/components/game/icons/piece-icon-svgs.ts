/** SVG markup for canvas rendering; matches SettlementIcon, RoadIcon, and CityIcon. */

export function settlementIconSvg(color: string): string {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M4 20 L4 10 L12 4 L20 10 L20 20 Z" fill="${color}" stroke="#333" stroke-width="1"/><rect x="10" y="14" width="4" height="6" fill="#fff" opacity="0.3"/></svg>`
}

export function roadIconSvg(color: string): string {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><line x1="4" y1="20" x2="20" y2="4" stroke="${color}" stroke-width="5" stroke-linecap="round"/></svg>`
}

export function cityIconSvg(color: string): string {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect x="3" y="12" width="8" height="10" fill="${color}" stroke="#333" stroke-width="1"/><rect x="13" y="8" width="8" height="14" fill="${color}" stroke="#333" stroke-width="1"/><rect x="5" y="6" width="14" height="4" fill="${color}"/></svg>`
}
