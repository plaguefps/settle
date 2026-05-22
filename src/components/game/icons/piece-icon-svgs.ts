/** SVG markup for canvas rendering; matches SettlementIcon, RoadIcon, and CityIcon. */

export function settlementIconSvg(color: string): string {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M4 20 L4 10 L12 4 L20 10 L20 20 Z" fill="${color}" stroke="#333" stroke-width="1"/><rect x="10" y="14" width="4" height="6" fill="#fff" opacity="0.3"/></svg>`
}

export function roadIconSvg(color: string): string {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><line x1="4" y1="20" x2="20" y2="4" stroke="${color}" stroke-width="5" stroke-linecap="round"/></svg>`
}

export function cityIconSvg(color: string): string {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M2 20 L2 11 L7 5 L12 11 L12 20 Z" fill="${color}" stroke="#333" stroke-width="1"/><path d="M12 20 L12 11 L17 3 L22 10 L22 20 Z" fill="${color}" stroke="#333" stroke-width="1"/><rect x="4" y="14" width="3" height="6" fill="#fff" opacity="0.3"/><rect x="15" y="14" width="3" height="6" fill="#fff" opacity="0.3"/></svg>`
}
