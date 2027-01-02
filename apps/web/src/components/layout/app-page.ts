import type { Message } from "../../app/message"
import type { Html } from "effect/ui/html"
import { type SeatId } from "@settle/game-engine"
import { type DecisionClock, type LobbyStage, type RoomSettings } from "@settle/protocol"
import { cva } from "class-variance-authority"
import { Option, String as Str } from "effect"
import { TooltipProvider } from "effect/ui/kit"
import { type CornerControl } from "../../app/corner"
import { type People, peopleOf } from "../../app/people"
import { type AppModel, shownSettings } from "../../app/root"
import { screenOf } from "../../app/table/screen"
import { cn } from "../../lib/cn"
import { homePage } from "../pages/home"
import { lobbyPage } from "../pages/lobby"
import { ClockPanel, clocksKey } from "../table/clock"
import { tableSection } from "../table/table"
import { cornerButton, cornerIcon, cornerTip } from "./corner-button"
import { gameLog, gameLogPopover } from "./game-log"
import { scalePopover } from "./scale"
import { soundPopover } from "./sound"
import { statusBanner } from "./status-banner"

type HeldLobby = {
	readonly lobby: LobbyStage
	readonly settings: RoomSettings
	readonly bots: ReadonlyArray<SeatId>
	readonly people: People
}

/** The held lobby, the seats in it the host gave to bots, and who sits in the others. */
const lobbyOf = (model: AppModel): Option.Option<HeldLobby> =>
	Option.flatMap(model.held, ({ stage, bots, profiles, colors, settings }) =>
		stage.kind === "lobby"
			? Option.some({
					lobby: stage,
					// What the host is choosing shows before the room has it.
					settings: shownSettings({ model, room: settings }),
					bots,
					people: peopleOf({ code: model.code, profiles, colors, bots }),
				})
			: Option.none(),
	)

const cornerPlace = cva("absolute z-3", {
	variants: {
		over: {
			table: "top-3.5 left-3.5 corner-flow phone:static phone:area-board phone:self-start",
			/** In line with the seats, and just above them. */
			lobby: "top-1.75 left-6 flex gap-2 phone:static phone:justify-center phone:pb-3",
		},
	},
})

type CornerInput = {
	readonly model: AppModel
	readonly over: "table" | "lobby"
	readonly h: Html.H<Message>
}

/** The room's own controls: the way out, the sound, how large it all is, and what happened so far. */
const corner = ({ model, over, h }: CornerInput) => {
	const tipOn = (control: CornerControl) => Option.contains(model.cornerTip, control)

	// Once one name has shown, the next comes at once.
	return TooltipProvider(h, {
		props: {},
		view: () =>
			h.div
				.attr("data-slot", "corner")
				.class(cornerPlace({ over }))
				.children(
					cornerTip({
						control: "leave",
						label: "Leave Room",
						shown: tipOn("leave"),
						open: false,
						h,
						view: trigger =>
							trigger(
								h.a
									.id("leave-room")
									.attr("href", "/")
									.class(cornerButton({ open: false })),
							).children(
								// Out through the door.
								cornerIcon({
									solids: [],
									lines: ["M10.5 4H5v16h5.5", "M10 12h9.5M15.5 7.5 20 12l-4.5 4.5"],
									h,
								}),
								h.span.class(cn("sr-only")).children("Leave Room"),
							),
					}),
					soundPopover({ sound: model.sound, open: model.soundOpen, tip: tipOn("sound"), h }),
					// A window with room for one size has nothing to choose.
					...(model.fitting.length > 1
						? [
								scalePopover({
									scale: model.scale,
									fitting: model.fitting,
									open: model.scaleOpen,
									tip: tipOn("scale"),
									h,
								}),
							]
						: []),
					...screenOf(model).pipe(
						Option.map(({ table, people }) =>
							gameLogPopover({
								log: model.log,
								viewer: table.view.own.id,
								people,
								open: model.gameLogOpen,
								pinned: model.gameLogPinned,
								tip: tipOn("game-log"),
								h,
							}),
						),
						Option.toArray,
					),
				),
	})
}

/** One key per view and clock set: a new one remounts the panel's countdown. */
const clockKey = (version: number, clocks: ReadonlyArray<DecisionClock>) =>
	`${version}|${clocksKey(clocks)}`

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
						corner({ model, over: "table", h }),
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
						corner: corner({ model, over: "lobby", h }),
					}),
				),
			),
			Option.getOrElse(() =>
				homePage({ model, banner: statusBanner({ model, over: "page", h }), h }),
			),
		),
	)
