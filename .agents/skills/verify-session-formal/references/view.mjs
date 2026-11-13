const labels = {
	placing: "Place settlements and roads",
	"deck-pending": "Shuffle the deck",
	"deck-failed": "Shuffle failed",
	"before-roll": "Your turn before rolling",
	"roll-pending": "Roll the dice",
	"after-roll": "Build, buy, or trade",
	finished: "Game won",
}

const steps = {
	Place: "you place the next piece",
	DeckComplete: "the deck is ready",
	DeckFail: "the shuffle fails",
	Retry: "you retry the shuffle",
	Roll: "you roll the dice",
	RollComplete: "the dice arrive [ordinary roll]",
	RollFail: "the dice draw fails",
	Build: "you build",
	EndTurn: "you end your turn",
	Win: "your score reaches victory",
}

export const title = "From placement to normal turns"

export const state = v => labels[v.phase]

export const step = action => steps[action.replace(/\(.*/, "")] ?? null
