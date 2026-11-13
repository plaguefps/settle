const labels = {
	ready: "Ready for an action",
	pending: "Waiting for a result",
	failed: "Result failed",
}

const steps = {
	Request: "you request an action",
	Complete: "the matching result arrives",
	Fail: "the action fails",
	Retry: "you retry with a fresh request",
	Restart: "you restart",
}

export const title = "Request recovery"

export const state = v => labels[v.phase]

export const step = action => steps[action.replace(/\(.*/, "")] ?? null
