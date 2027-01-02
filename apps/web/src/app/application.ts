import { RoomCode } from "@settle/protocol"
import { Array, Option, Schema } from "effect"
import { Component, Head } from "effect/ui"
import { HtmlSubscription } from "effect/ui/html"
import { appTitle, appView } from "../components/layout/app-page"
import { signInErrorText } from "../components/pages/account"
import { roomSubscription } from "../connections/room"
import { fitsQuery, ScaleStep } from "../display/settings"
import { Message } from "./message"
import { type AppModel, connectionRequest, initApp, appCommands, AppDef, updateApp } from "./root"

/**
 * The arrows set the volume wherever they have nothing else to do. A slider
 * takes its own, a text field keeps them, and the open log scrolls by them. A
 * pinned log stays open beside the game, so it has them only while it is focused.
 */
const volumeKeys = [
	{ key: "ArrowUp", shift: false, repeat: true, message: Message.PressedLouder() },
	{ key: "ArrowDown", shift: false, repeat: true, message: Message.PressedQuieter() },
]

const logTakesArrows = ({ gameLogOpen, gameLogPinned, gameLogFocused }: AppModel) =>
	gameLogOpen && (!gameLogPinned || gameLogFocused)

/** The `phone` variant of `style.css`. */
const phoneQuery = "(width <= 960px)"

const roomPath = /^\/r\/([^/]+)\/?$/

/** `/r/<code>` is an invite link; every other path starts a room. */
export const codeOf = (pathname: string): Option.Option<RoomCode> =>
	Option.flatMap(Option.fromNullishOr(roomPath.exec(pathname)), match =>
		Schema.decodeUnknownOption(RoomCode)(match[1]),
	)

/**
 * The whole page, without the room's Commands, for a test that settles them
 * itself. Links are plain anchors, so opening another room by its link loads the
 * page again. Only playing again moves a loaded page to another room.
 */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a component's call signature is Effect UI's.
export const AppNoDeps = AppDef.make({
	init: $ => ({
		...initApp({ origin: $.props.origin, code: $.props.code }),
		sound: $.props.sound,
		scale: $.props.scale,
		notice: Option.map($.props.signInError, signInErrorText),
	}),
	update: updateApp,
	subscriptions: ({ model }) => [
		roomSubscription(connectionRequest(model)),
		HtmlSubscription.onMediaQuery(phoneQuery, phone => Message.ResizedWindow({ phone })),
		...Array.map(ScaleStep.literals, step =>
			HtmlSubscription.onMediaQuery(fitsQuery(step), fits => Message.FittedScale({ step, fits })),
		),
		// The page may have only one table of keys.
		HtmlSubscription.shortcuts([
			...(Option.isSome(model.buildKind) || Option.isSome(model.tapped)
				? [{ key: "Escape", message: Message.PressedEscape() }]
				: []),
			...(Option.isSome(model.held) && !logTakesArrows(model) ? volumeKeys : []),
		]),
	],
	head: ({ model }) => [Head.title(appTitle(model))],
	view: (h, model) => appView(model, h),
})

/** The app with the room's Commands and socket; the entry point adds the platform Layers. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a component's call signature is Effect UI's.
export const App = AppNoDeps.pipe(Component.provide(appCommands))
