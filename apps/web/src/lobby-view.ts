import type { Html } from "@effect/ui/html"
import { type DecisionClock, type LobbyView } from "@settle/protocol"
import { Array, Option, pipe, String as Str } from "effect"
import { ClockPanel } from "./clock-view"
import { viewName } from "./connections/room"
import { Message } from "./message"
import {
	inviteLink,
	offersJoin,
	offersLeave,
	offersReconnect,
	type OnlineModel,
	refusedControl,
} from "./online"
import { OnlineStatus } from "./refs"
import { type Screen } from "./session-view"
import { page, tableSection } from "./view"

/** The screen for the view the room last sent this seat. It holds only that seat's own projection. */
export const onlineScreen = (model: OnlineModel): Option.Option<Screen> =>
	Option.flatMap(model.held, frame => {
		const { view } = frame
		const at = viewName(frame)
		const busy = Option.isSome(model.pending) || model.connection.kind !== "open"

		const waitText = Option.isSome(model.pending)
			? "Sending your action. Wait for the room."
			: "Not connected to the room. See the connection status above."

		if (view.kind === "placing")
			return Option.some({
				table: { kind: "placing", board: view.board, robber: view.board.robber, setup: view.view },
				ui: model,
				at,
				busy,
				waitText,
			})

		if (view.kind === "playing")
			return Option.some({
				table: {
					kind: "playing",
					board: view.board,
					view: view.view,
					running: view.view.phase.kind !== "terminal",
				},
				ui: model,
				at,
				busy,
				waitText,
			})

		return Option.none()
	})

const lobbyOf = (model: OnlineModel): Option.Option<LobbyView> =>
	Option.flatMap(model.held, ({ view }) =>
		view.kind === "lobby" ? Option.some(view) : Option.none(),
	)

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
const statusBanner = (model: OnlineModel, h: Html.H<Message>) =>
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

const lobbyPanel = (model: OnlineModel, lobby: LobbyView, h: Html.H<Message>) => {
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

const invitePanel = (model: OnlineModel, h: Html.H<Message>) =>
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

const entryPanel = (model: OnlineModel, h: Html.H<Message>) => {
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

const roomControls = (model: OnlineModel, h: Html.H<Message>) => [
	...Option.toArray(
		Option.map(model.code, code =>
			h.span.class("seed room-code").children(`Room ${Str.slice(0, 6)(code)}`),
		),
	),
	...Option.toArray(
		Option.map(model.held, ({ view }) =>
			h.span.class("seed seat-badge").children(`You are seat ${view.viewer}`),
		),
	),
	...Option.toArray(
		Option.map(model.code, () => h.a.attr("href", "/").class("new-room").children("New room")),
	),
]

/** One clock's part of the panel key: its decision, seats, timer kind, and time left. */
const clockPart = ({ decision, seats, timer }: DecisionClock) =>
	pipe(
		[decision, Array.join(seats, ""), timer.kind, timer.kind === "bot" ? "" : String(timer.left)],
		Array.join(":"),
	)

/** One key per view and clock set: a new one remounts the panel's countdown. */
const clockKey = (version: number, clocks: ReadonlyArray<DecisionClock>) =>
	pipe(clocks, Array.map(clockPart), Array.prepend(String(version)), Array.join("|"))

/**
 * The held view's clocks. A new view or new clocks remount the panel, so its
 * countdown starts from the `left` the room just sent.
 */
const clockPanel = (model: OnlineModel, h: Html.H<Message>) =>
	Option.match(model.held, {
		onNone: () => h.div.id("clock-status").class("clock-status"),
		onSome: ({ clocks, absent, version, view }) =>
			ClockPanel(h, {
				key: clockKey(version, clocks),
				props: {
					clocks,
					absent,
					finished: view.kind === "playing" && view.view.phase.kind === "terminal",
				},
			}),
	})

/** The document title: the room's code while the table is up, the lobby's name otherwise. */
export const onlineTitle = (model: OnlineModel) =>
	Option.isSome(onlineScreen(model))
		? Str.slice(0, 32)(`Settle · Room ${Option.getOrElse(model.code, () => "")}`)
		: "Settle · Online room"

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- Effect UI owns the view's (model, h) shape.
export const onlineView = (model: OnlineModel, h: Html.H<Message>) =>
	Option.match(onlineScreen(model), {
		onSome: screen =>
			page({
				footer: "Online base CATAN",
				h,
				content: [
					tableSection({
						screen,
						h,
						heading: screen.table.kind === "placing" ? "Initial placement" : "Online turns",
						controls: roomControls(model, h),
						notices: [statusBanner(model, h), clockPanel(model, h)],
					}),
				],
			}),
		onNone: () =>
			page({
				footer: "Online base CATAN",
				h,
				content: [
					h.section
						.class("board-section lobby")
						.attr("aria-label", "Online room")
						.children(
							h.div
								.class("board-heading")
								.children(
									h.div.children(
										h.p.class("eyebrow").children("Private online game"),
										h.h1.children(Option.isSome(lobbyOf(model)) ? "Room lobby" : "Online room"),
									),
									h.div.class("controls").children(roomControls(model, h)),
								),
							statusBanner(model, h),
							...Option.toArray(
								Option.map(model.placementError, text =>
									h.p.id("lobby-error").attr("role", "alert").class("lobby-error").children(text),
								),
							),
							Option.match(lobbyOf(model), {
								onNone: () => entryPanel(model, h),
								onSome: lobby => lobbyPanel(model, lobby, h),
							}),
							...(model.connection.kind === "stopped" && model.connection.reason === "removed"
								? []
								: [invitePanel(model, h)]),
						),
				],
			}),
	})
