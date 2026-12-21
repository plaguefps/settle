import type { Html } from "effect/ui/html"
import { cva } from "class-variance-authority"
import { Option } from "effect"
import { Message } from "../app/message"
import { StatusBanner } from "../app/refs"
import {
	ClaimSeat,
	offersJoin,
	offersLeave,
	offersReconnect,
	type AppModel,
	refusedControl,
} from "../app/root"
import { cn } from "../cn"
import { button, focusRing } from "./styles"

const connectionText = (model: AppModel) => {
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

const banner = cva(
	"mt-4.5 grid gap-1.5 rounded-md border border-l-4 border-line bg-panel px-4 py-3 text-14",
	{
		variants: {
			connection: {
				idle: "border-l-danger",
				connecting: "border-l-warning",
				open: "border-l-ok",
				waiting: "border-l-warning",
				unavailable: "border-l-danger",
				stopped: "border-l-ok",
				refused: "border-l-ok",
			},
		},
	},
)

type StatusBannerInput = {
	readonly model: AppModel
	readonly quiet: boolean
	readonly h: Html.H<Message>
}

/**
 * Connection state, room notices, and the manual retry. Always in the page,
 * since it is a live region and a focus target. The game screen asks for it
 * `quiet`: out of sight while connected with nothing to say.
 */
export const statusBanner = ({ model, quiet, h }: StatusBannerInput) =>
	h.div
		.ref(StatusBanner)
		.id("status-banner")
		.class(
			quiet && model.connection.kind === "open" && Option.isNone(model.notice)
				? cn("sr-only")
				: banner({ connection: model.connection.kind }),
		)
		.attr("role", "status")
		.attr("aria-live", "polite")
		.attr("tabindex", String(-1))
		.children(
			h.p
				.attr("data-slot", "connection")
				.class(cn("font-semibold"))
				.children(connectionText(model)),
			...model.notice.pipe(
				Option.map(notice => h.p.attr("data-slot", "notice").children(notice)),
				Option.toArray,
			),
			...(offersReconnect(model.connection)
				? [
						h.button
							.class(button({ intent: "outline", size: "regular" }))
							.id("reconnect")
							.disabled(model.requesting)
							.on("click", Message.ClickedReconnect())
							.children("Reconnect now"),
					]
				: []),
			...((model.connection.kind === "stopped" && model.connection.reason === "seat-mismatch") ||
			Option.contains(refusedControl(model.connection), "reload")
				? [
						h.button
							.class(button({ intent: "outline", size: "regular" }))
							.id("reload-room")
							.on("click", Message.ClickedReloadRoom())
							.children("Reload the room"),
					]
				: []),
			...(offersJoin(model)
				? [
						h.button
							.class(button({ intent: "outline", size: "regular" }))
							.id("rejoin-room")
							.disabled(model.requesting)
							.on("click", Message.ClickedJoin())
							.children(h.isRunning(ClaimSeat) ? "Joining…" : "Join again"),
					]
				: []),
			...(offersLeave(model.connection)
				? [h.a.id("new-room").class(focusRing).attr("href", "/").children("Start a new room")]
				: []),
		)
