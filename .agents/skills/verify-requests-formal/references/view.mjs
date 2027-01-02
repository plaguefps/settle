// Labels describe one browser tab of the seat "own". Other seats and tabs act through `Elsewhere`.
export const title = "Room commands and views"

export const state = v =>
	!v.open
		? "Disconnected; the pending action is abandoned"
		: v.pending !== 0
			? v.held < v.version
				? "Waiting for the room's answer; the room has moved on"
				: "Waiting for the room's answer"
			: v.held < v.version
				? "Showing an older view; the newer one is on its way"
				: "Showing the current view"

export const step = (action, from, to) => {
	const name = action.replace(/\(.*/, "")

	if (name === "Act" || name === "Submit") return "you act from the view you hold"

	if (name === "RoomEvent" || name === "Process")
		return to.version > from.version
			? "the room accepts it and pushes the new view"
			: "the room rejects a stale or foreign action"

	if (name === "Elsewhere") return "another seat acts"

	if (name === "Receive")
		return to.held > from.held
			? "a newer view arrives"
			: to.pending !== from.pending
				? "the room's answer arrives"
				: "a frame arrives that changes nothing"

	if (name === "Drop") return "the connection drops"

	if (name === "Reconnect") return "you reconnect; the room sends the current view"

	return null
}
