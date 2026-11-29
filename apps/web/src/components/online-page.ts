import type { Html } from "@effect/ui/html"
import { type DecisionClock, type LobbyView } from "@settle/protocol"
import { Array, Option, pipe, String as Str } from "effect"
import { type Message } from "../app/message"
import { type OnlineModel } from "../app/online"
import { onlineScreen } from "../app/screen"
import { ClockPanel } from "./clock"
import { entryPanel, invitePanel, lobbyPanel } from "./lobby"
import { page } from "./page"
import { statusBanner } from "./status-banner"
import { tableSection } from "./table"

const lobbyOf = (model: OnlineModel): Option.Option<LobbyView> =>
	Option.flatMap(model.held, ({ view }) =>
		view.kind === "lobby" ? Option.some(view) : Option.none(),
	)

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

const timerPart = (timer: DecisionClock["timer"]) => {
	switch (timer.kind) {
		case "running":
			// A clock the room rearmed may have the same time left as before, but not the same deadline.
			return `${timer.kind}:${timer.deadline}:${timer.left}`
		case "paused":
			return `${timer.kind}:${timer.left}`
		case "bot":
			return timer.kind
	}
}

/** One clock's part of the panel key: its decision, seats, and timer. */
const clockPart = ({ decision, seats, timer }: DecisionClock) =>
	pipe([decision, Array.join(seats, ""), timerPart(timer)], Array.join(":"))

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
						notices: [statusBanner({ model, h }), clockPanel(model, h)],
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
							statusBanner({ model, h }),
							...Option.toArray(
								Option.map(model.placementError, text =>
									h.p.id("lobby-error").attr("role", "alert").class("lobby-error").children(text),
								),
							),
							Option.match(lobbyOf(model), {
								onNone: () => entryPanel({ model, h }),
								onSome: lobby => lobbyPanel({ model, lobby, h }),
							}),
							...(model.connection.kind === "stopped" && model.connection.reason === "removed"
								? []
								: [invitePanel({ model, h })]),
						),
				],
			}),
	})
