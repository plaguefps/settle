const steps = {
	Roll: "you roll",
	Buy: "you buy a card for a later turn",
	Play: "you play a ready action card",
	Continue: "you complete the card effect",
	EndTurn: "you end the turn; new cards become ready",
	Win: "your score reaches victory",
}

export const title = "Play a development card"

export const state = v =>
	v.won === true
		? "Game won"
		: v.activity !== "ready"
			? {
					"moving-robber": "Resolve Knight robber effect",
					"two-free-roads": "Place up to two free roads",
					"one-free-road": "Place the remaining free road",
				}[v.activity]
			: `${v.timing === "before-roll" ? "Before rolling" : "After rolling"}: ${v.used === true ? "action card used" : "action card available"}`

export const step = action => steps[action.replace(/\(.*/, "")] ?? null
