import { Component, Head } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { RoomCode } from "@settle/protocol"
import { Option, Schema } from "effect"
import { roomSubscription } from "./connections/room"
import { onlineTitle, onlineView } from "./lobby-view"
import { Message } from "./message"
import { connectionRequest, initOnline, onlineCommands, OnlineModel, updateOnline } from "./online"

const roomPath = /^\/r\/([^/]+)\/?$/

/** `/r/<code>` is an invite link; every other path starts a room. */
export const codeOf = (pathname: string): Option.Option<RoomCode> =>
	Option.flatMap(Option.fromNullishOr(roomPath.exec(pathname)), match =>
		Schema.decodeUnknownOption(RoomCode)(match[1]),
	)

type Update = (model: OnlineModel, message: Message) => ReturnType<typeof updateOnline>

/**
 * The whole page, running `update`: the app's is `updateOnline`, and a test
 * passes one with a fake room behind it. Links are plain anchors, so moving
 * to another room loads the page again and each room starts from its own
 * `init`.
 */
export const onlineComponent = (update: Update) =>
	Html.component({
		name: "App",
		props: Schema.Struct({ origin: Schema.String, code: Schema.Option(RoomCode) }),
		model: OnlineModel,
		message: Message,
	}).make({
		init: $ => initOnline({ origin: $.props.origin, code: $.props.code }),
		update: ($, message) => {
			const next = update($.model, message)

			return next.commands.length === 0 ? next.model : $.set(next.model).run(...next.commands)
		},
		subscriptions: ({ model }) => [roomSubscription(connectionRequest(model))],
		head: ({ model }) => [Head.title(onlineTitle(model))],
		view: (h, model) => onlineView(model, h),
	})

/** The app with the room's Commands and socket; the entry point adds the platform Layers. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a component's call signature is Effect UI's.
export const App = onlineComponent(updateOnline).pipe(Component.provide(onlineCommands))
