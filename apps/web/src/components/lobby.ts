import type { Html } from "effect/ui/html"
import { type SeatId } from "@settle/game-engine"
import { type LobbyView } from "@settle/protocol"
import { cn } from "cn"
import { Array, Option } from "effect"
import { Message } from "../app/message"
import {
	ClaimSeat,
	CreateRoom,
	inviteLink,
	removableSeats,
	type AppModel,
	WaitToClaim,
} from "../app/root"
import { button } from "./styles"

const panel = cn("mt-6 grid max-w-lobby gap-3 text-15 leading-normal")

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
	bots,
	h,
}: {
	readonly model: AppModel
	readonly lobby: LobbyView
	/** The seats bots hold. */
	readonly bots: ReadonlyArray<SeatId>
	readonly h: Html.H<Message>
}) => {
	const claimed = Array.map(
		Array.filter(lobby.seats, seat => seat.claimed),
		seat => seat.id,
	)

	const isHost = lobby.viewer === lobby.host
	const ready = contiguous(claimed)
	const removable = removableSeats(model)
	const busy = Option.isSome(model.pending) || model.connection.kind !== "open"

	return h.div.class(panel).children(
		h.p
			.attr("data-slot", "you")
			.children(`You are seat ${lobby.viewer}${isHost ? ", the host" : ""}.`),
		h.h2.class(cn("text-29 font-semibold tracking-title narrow:text-25")).children("Seats"),
		h.ul
			.class(cn("grid gap-1.5"))
			.attr("aria-label", "Seats")
			.children(
				Array.map(lobby.seats, seat =>
					h.li
						.class(
							cn(
								"flex flex-wrap items-center justify-between gap-2 rounded-sm border border-line bg-white px-3 py-2.5",
								!seat.claimed && "border-dashed text-muted",
							),
						)
						.children(
							h.span.children(
								`Seat ${seat.id}: ${bots.includes(seat.id) ? "bot" : seat.claimed ? "taken" : "open"}${seat.id === lobby.viewer ? " (you)" : ""}${seat.id === lobby.host ? " (host)" : ""}`,
							),
							...(removable.includes(seat.id)
								? [
										h.button
											.id(`remove-seat-${seat.id}`)
											.class(button({ intent: "outline", size: "small" }))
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
						.id("add-bot")
						.class(button({ intent: "outline", size: "regular" }))
						.disabled(busy || claimed.length === lobby.seats.length)
						.on("click", Message.ClickedAddBot())
						.children("Add a bot"),
					h.button
						.id("start-game")
						.class(button({ intent: "primary", size: "regular" }))
						.disabled(busy || !ready)
						.on("click", Message.ClickedStart())
						.children(ready ? `Start game with ${claimed.length} seats` : "Start game"),
					h.p.children(
						!ready
							? Option.match(firstGap(lobby), {
									onNone: () =>
										"A game needs three or four seats taken. Share the invite link below, or add bots and play alone.",
									onSome: open =>
										`Seat ${open} is open; the next player to join takes it, or a bot can fill it. A game needs seats A to C or A to D taken.`,
								})
							: claimed.length === 3
								? "Seat D stays open. Start now with three seats, or fill it first."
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
	readonly model: AppModel
	readonly h: Html.H<Message>
}) =>
	Option.match(inviteLink(model), {
		onNone: () => h.div,
		onSome: link =>
			h.div.class(panel).children(
				h.label.class(cn("font-semibold")).attr("for", "invite-link").children("Invite link"),
				h.div.class(cn("flex min-w-0 gap-2")).children(
					h.input
						.id("invite-link")
						.class(
							cn(
								"min-w-0 flex-1 rounded-sm border border-line-strong bg-white px-2 py-2.5 text-13 text-black",
							),
						)
						.value(link)
						.attr("readonly", ""),
					h.button
						.id("copy-invite")
						.class(button({ intent: "outline", size: "regular" }))
						.on("click", Message.ClickedCopyInvite())
						.children("Copy link"),
				),
				h.p
					.class(cn("text-13 text-subtle"))
					.children(
						"Anyone with this link can take an open seat. If none is open, or the game has started, they take a bot's seat.",
					),
			),
	})

export const entryPanel = ({
	model,
	h,
}: {
	readonly model: AppModel
	readonly h: Html.H<Message>
}) => {
	if (Option.isNone(model.code))
		return h.div.class(panel).children(
			h.p.children(
				"Create a private room, then invite friends with its link, or fill the other seats with bots and play alone. Each browser plays its own seat and sees only its own hand.",
			),
			h.button
				.id("create-room")
				.class(button({ intent: "primary", size: "regular" }))
				.disabled(model.requesting)
				.on("click", Message.ClickedCreateRoom())
				.children(h.isRunning(CreateRoom) ? "Creating room…" : "Create a room"),
		)

	if (model.connection.kind === "idle")
		return h.div.class(panel).children(
			h.p.children(
				"You were invited to this room. Join to take an open seat, or a bot's seat if none is open.",
			),
			h.button
				.id("join-room")
				.class(button({ intent: "primary", size: "regular" }))
				.disabled(model.requesting)
				.on("click", Message.ClickedJoin())
				.children(
					h.isRunning(ClaimSeat) || h.isRunning(WaitToClaim) ? "Joining…" : "Join this room",
				),
		)

	return h.div
		.class(panel)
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
