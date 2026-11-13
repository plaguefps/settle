const labels = {
	discarding: "Seats discard in order",
	"moving-robber": "Move the robber",
	"choosing-victim": "Choose a victim",
	"theft-pending": "Draw a resource",
	"theft-failed": "Draw failed; victim locked",
	ready: "Resume your turn",
}

const steps = {
	Discard: "the next seat discards half",
	Move: "you move the robber",
	Choose: "you choose a victim",
	Fail: "the draw fails",
	Retry: "you retry the same victim",
	Draw: "the matching draw transfers one card",
}

export const title = "Resolve a seven"

export const state = v => labels[v.phase]

export const step = action => steps[action.replace(/\(.*/, "")] ?? null
