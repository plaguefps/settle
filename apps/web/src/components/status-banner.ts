import type { Html } from "@effect/ui/html"
import { Option } from "effect"
import { Message } from "../app/message"
import {
	offersJoin,
	offersLeave,
	offersReconnect,
	type OnlineModel,
	refusedControl,
} from "../app/online"
import { OnlineStatus } from "../app/refs"

const connectionText = (model: OnlineModel) => {
	const { connection } = model

	switch (connection.kind) {
		case "idle":
			return Option.isSome(model.code) ? "Not seated in this room." : "No room yet."
		case "connecting":
			return connection.attempt > 0
				? `Reconnecting to the room (attempt ${connection.attempt}).`
				: "Connecting to the room."
		case "open":
			return "Connected."
		case "waiting":
			return `Connection lost. Retrying (attempt ${connection.attempt}).`
		case "unavailable":
			return "Room unavailable."
		case "stopped":
			return connection.reason === "seat-unknown"
				? "Disconnected from the room."
				: connection.reason === "socket-refused"
					? "Disconnected: the room refuses this browser's connection."
					: connection.reason === "removed"
						? "Removed from the room."
						: connection.reason === "inactive"
							? "Disconnected for inactivity."
							: "Disconnected: the room sent a view for another seat."
		case "refused":
			return "The room refused this browser."
	}
}

/** Connection state, room notices, and the manual retry. Always rendered, so its state is never hidden. */
export const statusBanner = ({
	model,
	h,
}: {
	readonly model: OnlineModel
	readonly h: Html.H<Message>
}) =>
	h.div
		.ref(OnlineStatus)
		.id("online-status")
		.class(`online-status online-${model.connection.kind}`)
		.attr("role", "status")
		.attr("aria-live", "polite")
		.attr("tabindex", String(-1))
		.children(
			h.p.class("connection").children(connectionText(model)),
			...Option.toArray(Option.map(model.notice, notice => h.p.class("notice").children(notice))),
			...(offersReconnect(model.connection)
				? [
						h.button
							.id("reconnect")
							.disabled(model.request.kind !== "none")
							.on("click", Message.ClickedReconnect())
							.children("Reconnect now"),
					]
				: []),
			...((model.connection.kind === "stopped" && model.connection.reason === "seat-mismatch") ||
			Option.contains(refusedControl(model.connection), "reload")
				? [
						h.button
							.id("reload-room")
							.on("click", Message.ClickedReloadRoom())
							.children("Reload the room"),
					]
				: []),
			...(offersJoin(model)
				? [
						h.button
							.id("rejoin-room")
							.disabled(model.request.kind !== "none")
							.on("click", Message.ClickedJoin())
							.children(model.request.kind === "claiming" ? "Joining…" : "Join again"),
					]
				: []),
			...(offersLeave(model.connection)
				? [h.a.id("new-room").attr("href", "/").children("Start a new room")]
				: []),
		)
