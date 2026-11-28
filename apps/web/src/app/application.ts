import { Component, Head } from "@effect/ui"
import { RoomCode } from "@settle/protocol"
import { Option, Schema } from "effect"
import { onlineTitle, onlineView } from "../components/online-page"
import { roomSubscription } from "../connections/room"
import { connectionRequest, initOnline, onlineCommands, OnlineDef, updateOnline } from "./online"

const roomPath = /^\/r\/([^/]+)\/?$/

/** `/r/<code>` is an invite link; every other path starts a room. */
export const codeOf = (pathname: string): Option.Option<RoomCode> =>
	Option.flatMap(Option.fromNullishOr(roomPath.exec(pathname)), match =>
		Schema.decodeUnknownOption(RoomCode)(match[1]),
	)

/**
 * The whole page, without the room's Commands, for a test that settles them
 * itself. Links are plain anchors, so moving to another room loads the page
 * again and each room starts from its own `init`.
 */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a component's call signature is Effect UI's.
export const AppNoDeps = OnlineDef.make({
	init: $ => initOnline({ origin: $.props.origin, code: $.props.code }),
	update: updateOnline,
	subscriptions: ({ model }) => [roomSubscription(connectionRequest(model))],
	head: ({ model }) => [Head.title(onlineTitle(model))],
	view: (h, model) => onlineView(model, h),
})

/** The app with the room's Commands and socket; the entry point adds the platform Layers. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a component's call signature is Effect UI's.
export const App = AppNoDeps.pipe(Component.provide(onlineCommands))
