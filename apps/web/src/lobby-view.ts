import type { Document, Html, HtmlBuilder } from "foldkit/html"
import { type LobbyView } from "@settle/protocol"
import { Array, Option, String as Str } from "effect"
import { Message } from "./message"
import {
	inviteLink,
	offersJoin,
	offersLeave,
	offersReconnect,
	type OnlineModel,
	refusedControl,
} from "./online"
import { type Screen } from "./session-view"
import { page, tableSection } from "./view"

/**
 * The screen for the view the room last sent this seat. It holds only that
 * seat's own projection: no draws, no other seat's options, and no preview,
 * because the room judges every action.
 */
export const onlineScreen = (model: OnlineModel): Option.Option<Screen> =>
	Option.flatMap(model.held, ({ view }) => {
		const busy = Option.isSome(model.pending) || model.connection.kind !== "open"

		const waitText = Option.isSome(model.pending)
			? "Sending your action. Wait for the room."
			: "Not connected to the room. See the connection status above."

		if (view.kind === "placing")
			return Option.some({
				table: { kind: "placing", board: view.board, robber: view.board.robber, setup: view.view },
				ui: model,
				busy,
				waitText,
				local: Option.none(),
			})

		if (view.kind === "playing")
			return Option.some({
				table: {
					kind: "playing",
					board: view.board,
					view: view.view,
					draw: Option.none(),
					running: view.view.phase.kind !== "terminal",
					seatViews: [view.view],
					preview: () => Option.none(),
				},
				ui: model,
				busy,
				waitText,
				local: Option.none(),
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
						: "Disconnected: the room sent a view for another seat."
		case "refused":
			return "The room refused this browser."
	}
}

/** Connection state, room notices, and the manual retry. Always rendered, so its state is never hidden. */
const statusBanner = (model: OnlineModel, h: HtmlBuilder<Message>) =>
	h.div(
		[
			h.Id("online-status"),
			h.Class(`online-status online-${model.connection.kind}`),
			h.Role("status"),
			h.AriaLive("polite"),
			h.Tabindex(-1),
		],
		[
			h.p([h.Class("connection")], [connectionText(model)]),
			...Option.toArray(Option.map(model.notice, notice => h.p([h.Class("notice")], [notice]))),
			...(offersReconnect(model.connection)
				? [
						h.button(
							[
								h.Id("reconnect"),
								h.Disabled(model.request.kind !== "none"),
								h.OnClick(Message.ClickedReconnect()),
							],
							["Reconnect now"],
						),
					]
				: []),
			...((model.connection.kind === "stopped" && model.connection.reason === "seat-mismatch") ||
			Option.contains(refusedControl(model.connection), "reload")
				? [
						h.button(
							[h.Id("reload-room"), h.OnClick(Message.ClickedReloadRoom())],
							["Reload the room"],
						),
					]
				: []),
			...(offersJoin(model)
				? [
						h.button(
							[
								h.Id("rejoin-room"),
								h.Disabled(model.request.kind !== "none"),
								h.OnClick(Message.ClickedJoin()),
							],
							[model.request.kind === "claiming" ? "Joining…" : "Join again"],
						),
					]
				: []),
			...(offersLeave(model.connection)
				? [h.a([h.Id("back-online"), h.Href("/online")], ["Back to online"])]
				: []),
		],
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

const lobbyPanel = (model: OnlineModel, lobby: LobbyView, h: HtmlBuilder<Message>): Html => {
	const claimed = Array.map(
		Array.filter(lobby.seats, seat => seat.claimed),
		seat => seat.id,
	)

	const isHost = lobby.viewer === lobby.host
	const ready = contiguous(claimed)
	const busy = Option.isSome(model.pending) || model.connection.kind !== "open"

	return h.div(
		[h.Class("lobby-panel")],
		[
			h.p([h.Class("you")], [`You are seat ${lobby.viewer}${isHost ? ", the host" : ""}.`]),
			h.h2([], ["Seats"]),
			h.ul(
				[h.Class("lobby-seats"), h.AriaLabel("Seats")],
				Array.map(lobby.seats, seat =>
					h.li(
						[h.Class(seat.claimed ? "claimed" : "open")],
						[
							h.span(
								[],
								[
									`Seat ${seat.id}: ${seat.claimed ? "taken" : "open"}${seat.id === lobby.viewer ? " (you)" : ""}${seat.id === lobby.host ? " (host)" : ""}`,
								],
							),
							// Only the host sees this, and only beside another player's taken seat.
							...(isHost && seat.claimed && seat.id !== lobby.host
								? [
										h.button(
											[
												h.Id(`remove-seat-${seat.id}`),
												h.Class("remove-seat"),
												h.AriaLabel(`Remove seat ${seat.id}`),
												h.Disabled(busy),
												h.OnClick(Message.ClickedRemove({ seat: seat.id })),
											],
											["Remove"],
										),
									]
								: []),
						],
					),
				),
			),
			...(isHost
				? [
						h.button(
							[
								h.Id("start-game"),
								h.Class("primary"),
								h.Disabled(busy || !ready),
								h.OnClick(Message.ClickedStart()),
							],
							[ready ? `Start game with ${claimed.length} seats` : "Start game"],
						),
						h.p(
							[],
							[
								!ready
									? Option.match(firstGap(lobby), {
											onNone: () =>
												"A game needs three or four players. Share the invite link below.",
											onSome: open =>
												`Seat ${open} is open; the next player to join takes it. A game needs seats A to C or A to D taken.`,
										})
									: claimed.length === 3
										? "Seat D stays open. Start now for three players, or wait for a fourth."
										: "All four seats are taken.",
							],
						),
					]
				: [h.p([], ["Waiting for seat A, the host, to start the game."])]),
		],
	)
}

const invitePanel = (model: OnlineModel, h: HtmlBuilder<Message>) =>
	Option.match(inviteLink(model), {
		onNone: () => h.div([], []),
		onSome: link =>
			h.div(
				[h.Class("invite")],
				[
					h.label([h.For("invite-link")], ["Invite link"]),
					h.div(
						[h.Class("invite-row")],
						[
							h.input([h.Id("invite-link"), h.Value(link), h.Readonly(true)]),
							h.button(
								[h.Id("copy-invite"), h.OnClick(Message.ClickedCopyInvite())],
								["Copy link"],
							),
						],
					),
					h.p(
						[h.Class("hint")],
						["Anyone with this link can take an open seat until the game starts."],
					),
				],
			),
	})

const entryPanel = (model: OnlineModel, h: HtmlBuilder<Message>): Html => {
	if (Option.isNone(model.code))
		return h.div(
			[h.Class("lobby-panel")],
			[
				h.p(
					[],
					[
						"Create a private room, then send the invite link to two or three friends. Each browser plays its own seat and sees only its own hand.",
					],
				),
				h.button(
					[
						h.Id("create-room"),
						h.Class("primary"),
						h.Disabled(model.request.kind !== "none"),
						h.OnClick(Message.ClickedCreateRoom()),
					],
					[model.request.kind === "creating" ? "Creating room…" : "Create a room"],
				),
			],
		)

	if (model.connection.kind === "idle")
		return h.div(
			[h.Class("lobby-panel")],
			[
				h.p([], ["You were invited to this room. Join to take the next open seat."]),
				h.button(
					[
						h.Id("join-room"),
						h.Class("primary"),
						h.Disabled(model.request.kind !== "none"),
						h.OnClick(Message.ClickedJoin()),
					],
					[model.request.kind === "claiming" ? "Joining…" : "Join this room"],
				),
			],
		)

	return h.div(
		[h.Class("lobby-panel")],
		[
			h.p(
				[],
				[
					model.connection.kind === "stopped" && model.connection.reason === "removed"
						? "You are no longer in this room. To play again, open the invite link the host sends you."
						: model.connection.kind === "unavailable" || model.connection.kind === "refused"
							? "This room cannot be loaded."
							: "Waiting for the room.",
				],
			),
		],
	)
}

const roomControls = (model: OnlineModel, h: HtmlBuilder<Message>) => [
	...Option.toArray(
		Option.map(model.code, code =>
			h.span([h.Class("seed room-code")], [`Room ${Str.slice(0, 6)(code)}`]),
		),
	),
	...Option.toArray(
		Option.map(model.held, ({ view }) =>
			h.span([h.Class("seed seat-badge")], [`You are seat ${view.viewer}`]),
		),
	),
	h.a([h.Href("/"), h.Class("play-online")], ["Local game"]),
]

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- Foldkit owns this callback signature.
export const onlineView = (model: OnlineModel, h: HtmlBuilder<Message>): Document =>
	Option.match(onlineScreen(model), {
		onSome: screen =>
			page({
				title: Str.slice(0, 32)(`Settle · Room ${Option.getOrElse(model.code, () => "")}`),
				footer: "Online base CATAN",
				h,
				content: [
					tableSection({
						screen,
						h,
						heading: screen.table.kind === "placing" ? "Initial placement" : "Online turns",
						controls: roomControls(model, h),
						notices: [statusBanner(model, h)],
					}),
				],
			}),
		onNone: () =>
			page({
				title: "Settle · Online room",
				footer: "Online base CATAN",
				h,
				content: [
					h.section(
						[h.Class("board-section lobby"), h.AriaLabel("Online room")],
						[
							h.div(
								[h.Class("board-heading")],
								[
									h.div(
										[],
										[
											h.p([h.Class("eyebrow")], ["Private online game"]),
											h.h1([], [Option.isSome(lobbyOf(model)) ? "Room lobby" : "Online room"]),
										],
									),
									h.div([h.Class("controls")], roomControls(model, h)),
								],
							),
							statusBanner(model, h),
							// A refused start or a failed send lands here; the table shows it in its turn status.
							...Option.toArray(
								Option.map(model.placementError, text =>
									h.p([h.Id("lobby-error"), h.Role("alert"), h.Class("lobby-error")], [text]),
								),
							),
							Option.match(lobbyOf(model), {
								onNone: () => entryPanel(model, h),
								onSome: lobby => lobbyPanel(model, lobby, h),
							}),
							// A removed player gets only the way back, not the link to hand on.
							...(model.connection.kind === "stopped" && model.connection.reason === "removed"
								? []
								: [invitePanel(model, h)]),
						],
					),
				],
			}),
	})
