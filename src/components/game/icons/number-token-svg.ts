import {
	GAME_NUMBER_HOT,
	GAME_NUMBER_NORMAL,
	GAME_PARCHMENT,
	GAME_PARCHMENT_EDGE,
	NUMBER_PIPS,
} from "@/lib/game-theme"

export function numberTokenSvg(num: number, size = 48): string {
	const isHot = num === 6 || num === 8
	const radius = isHot ? 21 : 18
	const fontSize = isHot ? 18 : 16
	const fill = isHot ? GAME_NUMBER_HOT : GAME_NUMBER_NORMAL
	const pips = NUMBER_PIPS[num] ?? 0
	const pipY = 34
	const pipSpacing = 5
	const pipStartX = 24 - ((pips - 1) * pipSpacing) / 2

	let pipMarkup = ""
	for (let i = 0; i < pips; i++) {
		const cx = pipStartX + i * pipSpacing
		pipMarkup += `<circle cx="${cx}" cy="${pipY}" r="2.2" fill="${fill}"/>`
	}

	return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 48 48">
  <defs>
    <radialGradient id="parch" cx="40%" cy="35%" r="65%">
      <stop offset="0%" stop-color="#fffef8"/>
      <stop offset="100%" stop-color="${GAME_PARCHMENT}"/>
    </radialGradient>
    <filter id="tokenShadow" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="#000" flood-opacity="0.35"/>
    </filter>
  </defs>
  <circle cx="24" cy="22" r="${radius}" fill="url(#parch)" stroke="${GAME_PARCHMENT_EDGE}" stroke-width="1.2" filter="url(#tokenShadow)"/>
  <text x="24" y="26" text-anchor="middle" dominant-baseline="middle" font-family="Cinzel, Georgia, serif" font-size="${fontSize}" font-weight="700" fill="${fill}">${num}</text>
  ${pipMarkup}
</svg>`
}
