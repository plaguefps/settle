import type { Html } from "effect/ui/html"
import { type SeatId } from "@settle/game-engine"
import { type DecisionClock, type LobbyStage } from "@settle/protocol"
import { Array, Option, pipe, String as Str } from "effect"
import { Message } from "../app/message"
import { type AppModel } from "../app/root"
import { screenOf } from "../app/screen"
import { cn } from "../cn"
import { ClockPanel } from "./clock"
import { entryPanel, invitePanel, lobbyPanel } from "./lobby"
import { page, sectionHeading, tablePage } from "./page"
import { statusBanner } from "./status-banner"
import { focusRing, microLabel } from "./styles"
import { tableSection } from "./table"

type HeldLobby = { readonly lobby: LobbyStage; readonly bots: ReadonlyArray<SeatId> }

/** The held lobby, and the seats in it the host gave to bots. */
const lobbyOf = (model: AppModel): Option.Option<HeldLobby> =>
	Option.flatMap(model.held, ({ stage, bots }) =>
		stage.kind === "lobby" ? Option.some({ lobby: stage, bots }) : Option.none(),
	)

const roomLabel = cn(microLabel, "whitespace-nowrap text-muted narrow:text-9")

const roomCode = (model: AppModel, h: Html.H<Message>) =>
	model.code.pipe(
		Option.map(code => h.span.class(roomLabel).children(`Room ${Str.slice(0, 6)(code)}`)),
		Option.toArray,
	)

const newRoom = (model: AppModel, h: Html.H<Message>) =>
	model.code.pipe(
		Option.map(() =>
			h.a
				.attr("href", "/")
				.class(
					cn(focusRing, "text-13 font-semibold whitespace-nowrap underline underline-offset-3"),
				)
				.children("New room"),
		),
		Option.toArray,
	)

const muteToggle = (model: AppModel, h: Html.H<Message>) =>
	h.button
		.id("mute-toggle")
		.attr("type", "button")
		.attr("aria-pressed", model.muted ? "true" : "false")
		.class(
			cn(
				focusRing,
				"cursor-pointer text-13 font-semibold whitespace-nowrap text-muted underline underline-offset-3 hover:text-ink",
			),
		)
		.on("click", Message.ClickedToggleMute())
		.children(model.muted ? "Unmute" : "Mute")

const isRemoved = (model: AppModel) =>
	model.connection.kind === "stopped" && model.connection.reason === "removed"

const roomControls = (model: AppModel, h: Html.H<Message>) => [
	...roomCode(model, h),
	...model.held.pipe(
		Option.map(({ stage }) =>
			h.span.class(cn(roomLabel, "text-ink")).children(`You are seat ${stage.viewer}`),
		),
		Option.toArray,
	),
	...(isRemoved(model) ? [] : [muteToggle(model, h)]),
	...newRoom(model, h),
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
const clockPanel = (model: AppModel, h: Html.H<Message>) =>
	Option.match(model.held, {
		onNone: () => h.span.id("clock-status"),
		onSome: ({ clocks, version, stage }) =>
			ClockPanel(h, {
				key: clockKey(version, clocks),
				props: { clocks, viewer: Option.some(stage.viewer) },
			}),
	})

/** The document title: the room's code while the table is up, the lobby's name otherwise. */
export const appTitle = (model: AppModel) =>
	Option.isSome(screenOf(model))
		? Str.slice(0, 32)(`Settle · Room ${Option.getOrElse(model.code, () => "")}`)
		: "Settle · Game room"

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- Effect UI owns the view's (model, h) shape.
export const appView = (model: AppModel, h: Html.H<Message>) =>
	Option.match(screenOf(model), {
		onSome: screen =>
			tablePage({
				h,
				controls: [...roomCode(model, h), muteToggle(model, h), ...newRoom(model, h)],
				content: [
					tableSection({
						screen,
						h,
						banner: statusBanner({ model, quiet: true, h }),
						clock: clockPanel(model, h),
					}),
				],
			}),
		onNone: () =>
			page({
				footer: "Base CATAN",
				h,
				content: [
					h.section.attr("aria-label", "Game room").children(
						sectionHeading({
							eyebrow: "Private game",
							heading: Option.isSome(lobbyOf(model)) ? "Room lobby" : "Game room",
							controls: roomControls(model, h),
							h,
						}),
						statusBanner({ model, quiet: false, h }),
						...model.placementError.pipe(
							Option.map(text =>
								h.p
									.id("lobby-error")
									.attr("role", "alert")
									.class(
										cn(
											"mt-3.5 rounded-sm border-l-4 border-danger bg-danger-soft px-3.5 py-2.5 text-14",
										),
									)
									.children(text),
							),
							Option.toArray,
						),
						Option.match(lobbyOf(model), {
							onNone: () => entryPanel({ model, h }),
							onSome: ({ lobby, bots }) => lobbyPanel({ model, lobby, bots, h }),
						}),
						...(isRemoved(model) ? [] : [invitePanel({ model, h })]),
					),
				],
			}),
	})
