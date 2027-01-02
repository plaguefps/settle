const labels = {
	ready: "Your turn after rolling",
	offered: "An open offer is on the table",
	confirmed: "Both hands update together",
	closed: "Offer closed; hands unchanged",
}

const steps = {
	Propose: "the active seat opens or replaces an offer",
	Respond: "a table seat responds or changes its response",
	Confirm: "the offeror confirms one agreed partner",
	Close: "the offeror closes the offer",
}

export const title = "Open-table trade"

export const state = v =>
	v.phase === "offered"
		? Object.values(v.responses ?? {}).some(r => r === "accepted" || r.startsWith("counter"))
			? "Responses are ready to confirm"
			: "Waiting for table responses"
		: labels[v.phase]

export const step = action => steps[action.replace(/\(.*/, "")] ?? null
