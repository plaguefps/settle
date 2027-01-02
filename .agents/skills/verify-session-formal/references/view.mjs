const labels = {
	lobby: "Seats join the lobby",
	placing: "Place settlements and roads",
	finished: "Game won",
}

export const title = "From lobby to normal turns"

export const state = v =>
	v.draw !== "none"
		? v.draw === "deck"
			? "Final placement: the room shuffles the deck"
			: "Roll: the room draws the dice"
		: v.phase === "playing"
			? v.rolled
				? "Build, buy, or trade"
				: "Your turn before rolling"
			: labels[v.phase]

const steps = {
	Claim: "a seat joins",
	Start: "the host starts with three or four seats",
	Place: "you place the next piece",
	Roll: "you roll the dice",
	Settle: "the room draws before saving",
	Build: "you build",
	EndTurn: "you end your turn",
	Win: "your score reaches victory",
	Save: "the room saves and sends each seat its view",
}

export const step = action => steps[action.replace(/\(.*/, "")] ?? null
