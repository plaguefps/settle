import type { Html } from "effect/ui/html"
import { type SeatId } from "@settle/game-engine"
import { type DecisionClock, type LobbyStage, type RoomSettings } from "@settle/protocol"
import { Array, Option, pipe, String as Str } from "effect"
import { Message } from "../../app/message"
import { type People, peopleOf } from "../../app/people"
import { type AppModel, shownSettings } from "../../app/root"
import { screenOf } from "../../app/table/screen"
import { cn } from "../../lib/cn"
import { homePage } from "../pages/home"
import { lobbyPage } from "../pages/lobby"
import { ClockPanel } from "../table/clock"
import { tableSection } from "../table/table"
import { pressable } from "../ui/pressable"
import { cornerButton, gameLog, gameLogPopover } from "./game-log"
import { statusBanner } from "./status-banner"

type HeldLobby = {
	readonly lobby: LobbyStage
	readonly settings: RoomSettings
	readonly bots: ReadonlyArray<SeatId>
	readonly people: People
}

/** The held lobby, the seats in it the host gave to bots, and who sits in the others. */
const lobbyOf = (model: AppModel): Option.Option<HeldLobby> =>
	Option.flatMap(model.held, ({ stage, bots, profiles, settings }) =>
		stage.kind === "lobby"
			? Option.some({
					lobby: stage,
					// What the host is choosing shows before the room has it.
					settings: shownSettings({ model, room: settings }),
					bots,
					people: peopleOf({ code: model.code, profiles }),
				})
			: Option.none(),
	)

/** The room's own controls: what happened so far, the sound, and the way to another room. */
const corner = (model: AppModel, h: Html.H<Message>) =>
	h.div
		.attr("data-slot", "corner")
		.class(
			cn(
				"absolute top-3.5 left-3.5 z-3 flex items-center links-under-sheet tablet:max-w-50 tablet:flex-wrap phone:static phone:area-corner phone:self-end phone:justify-self-center phone:pb-3",
			),
		)
		.children(
			...screenOf(model).pipe(
				Option.map(({ table, people }) =>
					gameLogPopover({
						log: model.log,
						viewer: table.view.own.id,
						people,
						open: model.gameLogOpen,
						h,
					}),
				),
				Option.toArray,
			),
			// Its name says what a press does, so it reports no pressed state beside it.
			pressable({
				element: h.button.key("mute").id("mute-toggle").class(cornerButton),
				disabled: false,
				onPress: Message.ClickedToggleMute(),
			}).children(model.muted ? "Unmute" : "Mute"),
			h.a.key("new-room").attr("href", "/").class(cornerButton).children("New room"),
		)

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
		onSome: ({ clocks, version, stage, settings }) =>
			ClockPanel(h, {
				key: clockKey(version, clocks),
				props: {
					clocks,
					viewer: Option.some(stage.viewer),
					turnSeconds: settings.turnSeconds,
				},
			}),
	})

/** The document title: the room's code while the table is up, the lobby's name otherwise. */
export const appTitle = (model: AppModel) =>
	Option.isSome(screenOf(model))
		? Str.slice(0, 32)(`Settle · Room ${Option.getOrElse(model.code, () => "")}`)
		: "Settle · Game room"

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- Effect UI owns the view's (model, h) shape.
export const appView = (model: AppModel, h: Html.H<Message>) =>
	h.div.children(
		screenOf(model).pipe(
			Option.map(screen =>
				tableSection({
					screen,
					h,
					banner: statusBanner({ model, over: "table", h }),
					corner: h.div.class(cn("contents")).children(
						corner(model, h),
						gameLog({
							log: model.log,
							viewer: screen.table.view.own.id,
							people: screen.people,
							h,
						}),
					),
					clock: clockPanel(model, h),
				}),
			),
			Option.orElse(() =>
				Option.map(lobbyOf(model), ({ lobby, settings, bots, people }) =>
					lobbyPage({
						model,
						lobby,
						settings,
						bots,
						people,
						h,
						banner: statusBanner({ model, over: "table", h }),
						corner: corner(model, h),
					}),
				),
			),
			Option.getOrElse(() =>
				homePage({ model, banner: statusBanner({ model, over: "page", h }), h }),
			),
		),
	)
