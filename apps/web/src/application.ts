import type { Document, HtmlBuilder } from "foldkit/html"
import { RoomCode } from "@settle/protocol"
import { Effect, Equivalence, Option, Schema } from "effect"
import { Command, Navigation, Url, type Update } from "foldkit"
import { countdownTicks } from "./connections/countdown"
import { roomConnection } from "./connections/room"
import { onlineView } from "./lobby-view"
import { Message } from "./message"
import {
	connectionRequest,
	initOnline,
	isCounting,
	type OnlineModel,
	updateOnline,
	type RoomServices,
} from "./online"

const roomPath = /^\/r\/([^/]+)\/?$/

/** `/r/<code>` is an invite link; every other path starts a room. */
const codeOf = (url: Url.Url): Option.Option<RoomCode> =>
	Option.flatMap(Option.fromNullishOr(roomPath.exec(url.pathname)), match =>
		Schema.decodeUnknownOption(RoomCode)(match[1]),
	)

const originOf = (url: Url.Url) =>
	`${url.protocol}//${url.host}${Option.match(url.port, { onNone: () => "", onSome: port => `:${port}` })}`

const sameCode = Option.makeEquivalence(Equivalence.strictEqual<string>())

export const LoadUrl = Command.define("LoadUrl", {
	args: { href: Schema.String },
	messages: [Message.CompletedNavigation],
	execute: ({ href }) => Navigation.load(href).pipe(Effect.as(Message.CompletedNavigation())),
})

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- Foldkit owns this callback signature.
export const initApp = (url: Url.Url): Update.Return<OnlineModel, Message, RoomServices> => ({
	model: initOnline({ origin: originOf(url), code: codeOf(url) }),
})

/** Moving to another room reloads the page, so each room starts from its own init. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- Foldkit owns this callback signature.
export const updateApp = (
	model: OnlineModel,
	message: Message,
): Update.Return<OnlineModel, Message, RoomServices> => {
	if (message._tag === "RequestedUrl")
		return {
			model,
			commands: [
				LoadUrl({
					href:
						message.request._tag === "Internal"
							? Url.toString(message.request.url)
							: message.request.href,
				}),
			],
		}

	if (message._tag === "ChangedUrl")
		return sameCode(codeOf(message.url), model.code)
			? { model }
			: { model, commands: [LoadUrl({ href: Url.toString(message.url) })] }

	return updateOnline(model, message)
}

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- Foldkit owns this callback signature.
export const viewApp = (model: OnlineModel, h: HtmlBuilder<Message>): Document =>
	onlineView(model, h)

const room = roomConnection<OnlineModel>(model => connectionRequest(model))

export const { managedResources } = room

export const subscriptions = { ...room.subscriptions, ...countdownTicks<OnlineModel>(isCounting) }
