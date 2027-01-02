const labels = {
	discarding: "Owing seats discard, any order",
	"moving-robber": "Move the robber",
	"choosing-victim": "Choose a victim",
	"theft-pending": "Draw a resource",
	"theft-failed": "Draw failed; victim locked",
	ready: "Resume your turn",
}

const steps = {
	Discard: "an owing seat discards half",
	Move: "you move the robber",
	MoveAndTake: "you move the robber to its only victim",
	Choose: "you choose a victim",
	Fail: "the draw fails",
	Retry: "you retry the same victim",
	Draw: "the matching draw transfers one card",
}

export const title = "Resolve a seven"

export const state = v => labels[v.phase]

export const step = (action, _from, to) =>
	action.startsWith("Discard") && to.phase !== "discarding"
		? to.phase === "ready"
			? "the last owing seat discards half, and no hex is open to the robber"
			: "the last owing seat discards half"
		: (steps[action.replace(/\(.*/, "")] ?? null)
