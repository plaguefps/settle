import type { Html } from "effect/ui/html"
import { cva } from "class-variance-authority"
import { Option } from "effect"
import { Message } from "../../app/message"
import { StatusBanner } from "../../app/refs"
import {
	ClaimSeat,
	isMoved,
	offersJoin,
	offersLeave,
	offersReconnect,
	type AppModel,
	refusedControl,
} from "../../app/root"
import { cn } from "../../lib/cn"
import { pressable } from "../ui/pressable"
import { button, focusRing, paper } from "../ui/styles"

const connectionText = (model: AppModel) => {
	const { connection } = model

	switch (connection.kind) {
		case "idle":
			return Option.isSome(model.code) ? "Not seated in this room." : "No room yet."
		case "connecting":
			return connection.attempt > 0
				? `Reconnecting to the room (attempt ${connection.attempt}).`
				: "Connecting to the room."
		case "checking":
			return "Connecting to the room."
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
							: connection.reason === "moved"
								? "Playing in another browser."
								: "Disconnected: the room sent a view for another seat."
		case "refused":
			return "The room refused this browser."
	}
}

const banner = cva(
	cn(paper, "z-20 grid w-max justify-items-start gap-1.5 px-4.5 pt-3 pb-4 text-16"),
	{
		variants: {
			/** Over the table it lies on top, and on a page it is part of the text. */
			over: {
				table: "fixed top-3 left-1/2 max-w-90 -translate-x-1/2 phone:top-inset phone:w-11/12",
				page: "max-w-full",
			},
		},
	},
)

/** Whether all is as it should be, so there is nothing to show. */
const isQuiet = ({ connection, notice }: AppModel) =>
	Option.isNone(notice) &&
	(connection.kind === "open" ||
		connection.kind === "idle" ||
		(connection.kind === "connecting" && connection.attempt === 0) ||
		(connection.kind === "checking" && connection.attempt === 1))

type StatusBannerInput = {
	readonly model: AppModel
	readonly over: "table" | "page"
	readonly h: Html.H<Message>
}

/**
 * Connection state, room notices, and the manual retry. Always in the page,
 * since it is a live region and a focus target, but out of sight while the
 * connection is well and there is nothing to say.
 */
export const statusBanner = ({ model, over, h }: StatusBannerInput) =>
	h.div
		.ref(StatusBanner)
		.id("status-banner")
		.class(isQuiet(model) ? cn("sr-only") : banner({ over }))
		.attr("role", "status")
		.attr("aria-live", "polite")
		.attr("tabindex", String(-1))
		.children(
			h.p.attr("data-slot", "connection").class(cn("font-bold")).children(connectionText(model)),
			...model.notice.pipe(
				Option.map(notice => h.p.attr("data-slot", "notice").children(notice)),
				Option.toArray,
			),
			...(offersReconnect(model.connection)
				? [
						pressable({
							element: h.button.class(button()).id("reconnect"),
							disabled: model.requesting,
							onPress: Message.ClickedReconnect(),
						}).children("Reconnect now"),
					]
				: []),
			...((model.connection.kind === "stopped" && model.connection.reason === "seat-mismatch") ||
			Option.contains(refusedControl(model.connection), "reload")
				? [
						pressable({
							element: h.button.class(button()).id("reload-room"),
							disabled: false,
							onPress: Message.ClickedReloadRoom(),
						}).children("Reload the room"),
					]
				: []),
			...(offersJoin(model)
				? [
						pressable({
							element: h.button.class(button()).id("rejoin-room"),
							disabled: model.requesting,
							onPress: Message.ClickedJoin(),
						}).children(
							h.isRunning(ClaimSeat)
								? "Joining…"
								: isMoved(model.connection)
									? "Play here"
									: "Join again",
						),
					]
				: []),
			...(offersLeave(model.connection)
				? [
						h.a
							.id("new-room")
							.class(cn(focusRing, "font-bold underline underline-offset-4"))
							.attr("href", "/")
							.children("Start a new room"),
					]
				: []),
		)
