const labels = {
	ready: "Your turn after rolling",
	offered: "An offer awaits a response",
	accepted: "Both hands update together",
	closed: "Offer closed; hands unchanged",
}

const steps = {
	Propose: "a participant proposes a trade",
	Counter: "the recipient counters",
	Accept: "the recipient accepts",
	Close: "a participant closes the offer",
}

export const title = "Trade with another seat"

export const state = v =>
	v.phase === "offered"
		? v.to === 1
			? "You consider the offer"
			: "The other seat considers your offer"
		: labels[v.phase]

export const step = action => steps[action.replace(/\(.*/, "")] ?? null
