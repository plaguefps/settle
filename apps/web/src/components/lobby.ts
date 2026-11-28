import type { Html } from "@effect/ui/html"
import { type LobbyView } from "@settle/protocol"
import { Array, Option } from "effect"
import { Message } from "../app/message"
import { inviteLink, type OnlineModel } from "../app/online"

const contiguous = (claimed: ReadonlyArray<string>) =>
	(claimed.length === 3 || claimed.length === 4) &&
	Array.every(claimed, (seat, index) => seat === "ABCD"[index])

/** The first open seat that a taken seat follows: the gap a removal leaves, which the next joiner fills. */
const firstGap = (lobby: LobbyView) =>
	Option.flatMap(
		Array.findFirstIndex(lobby.seats, seat => !seat.claimed),
		index =>
			Array.some(lobby.seats.slice(index + 1), seat => seat.claimed)
				? Option.map(Array.get(lobby.seats, index), seat => seat.id)
				: Option.none(),
	)

export const lobbyPanel = ({
	model,
	lobby,
	h,
}: {
	readonly model: OnlineModel
	readonly lobby: LobbyView
	readonly h: Html.H<Message>
}) => {
	const claimed = Array.map(
		Array.filter(lobby.seats, seat => seat.claimed),
		seat => seat.id,
	)

	const isHost = lobby.viewer === lobby.host
	const ready = contiguous(claimed)
	const busy = Option.isSome(model.pending) || model.connection.kind !== "open"

	return h.div.class("lobby-panel").children(
		h.p.class("you").children(`You are seat ${lobby.viewer}${isHost ? ", the host" : ""}.`),
		h.h2.children("Seats"),
		h.ul
			.class("lobby-seats")
			.attr("aria-label", "Seats")
			.children(
				Array.map(lobby.seats, seat =>
					h.li.class(seat.claimed ? "claimed" : "open").children(
						h.span.children(
							`Seat ${seat.id}: ${seat.claimed ? "taken" : "open"}${seat.id === lobby.viewer ? " (you)" : ""}${seat.id === lobby.host ? " (host)" : ""}`,
						),
						...(isHost && seat.claimed && seat.id !== lobby.host
							? [
									h.button
										.id(`remove-seat-${seat.id}`)
										.class("remove-seat")
										.attr("aria-label", `Remove seat ${seat.id}`)
										.disabled(busy)
										.on("click", Message.ClickedRemove({ seat: seat.id }))
										.children("Remove"),
								]
							: []),
					),
				),
			),
		...(isHost
			? [
					h.button
						.id("start-game")
						.class("primary")
						.disabled(busy || !ready)
						.on("click", Message.ClickedStart())
						.children(ready ? `Start game with ${claimed.length} seats` : "Start game"),
					h.p.children(
						!ready
							? Option.match(firstGap(lobby), {
									onNone: () => "A game needs three or four players. Share the invite link below.",
									onSome: open =>
										`Seat ${open} is open; the next player to join takes it. A game needs seats A to C or A to D taken.`,
								})
							: claimed.length === 3
								? "Seat D stays open. Start now for three players, or wait for a fourth."
								: "All four seats are taken.",
					),
				]
			: [h.p.children("Waiting for seat A, the host, to start the game.")]),
	)
}

export const invitePanel = ({
	model,
	h,
}: {
	readonly model: OnlineModel
	readonly h: Html.H<Message>
}) =>
	Option.match(inviteLink(model), {
		onNone: () => h.div,
		onSome: link =>
			h.div
				.class("invite")
				.children(
					h.label.attr("for", "invite-link").children("Invite link"),
					h.div
						.class("invite-row")
						.children(
							h.input.id("invite-link").value(link).attr("readonly", ""),
							h.button
								.id("copy-invite")
								.on("click", Message.ClickedCopyInvite())
								.children("Copy link"),
						),
					h.p
						.class("hint")
						.children("Anyone with this link can take an open seat until the game starts."),
				),
	})

export const entryPanel = ({
	model,
	h,
}: {
	readonly model: OnlineModel
	readonly h: Html.H<Message>
}) => {
	if (Option.isNone(model.code))
		return h.div.class("lobby-panel").children(
			h.p.children(
				"Create a private room, then send the invite link to two or three friends. Each browser plays its own seat and sees only its own hand.",
			),
			h.button
				.id("create-room")
				.class("primary")
				.disabled(model.request.kind !== "none")
				.on("click", Message.ClickedCreateRoom())
				.children(model.request.kind === "creating" ? "Creating room…" : "Create a room"),
		)

	if (model.connection.kind === "idle")
		return h.div.class("lobby-panel").children(
			h.p.children("You were invited to this room. Join to take the next open seat."),
			h.button
				.id("join-room")
				.class("primary")
				.disabled(model.request.kind !== "none")
				.on("click", Message.ClickedJoin())
				.children(model.request.kind === "claiming" ? "Joining…" : "Join this room"),
		)

	return h.div
		.class("lobby-panel")
		.children(
			h.p.children(
				model.connection.kind === "stopped" && model.connection.reason === "removed"
					? "You are no longer in this room. To play again, open the invite link the host sends you."
					: model.connection.kind === "unavailable" || model.connection.kind === "refused"
						? "This room cannot be loaded."
						: "Waiting for the room.",
			),
		)
}
