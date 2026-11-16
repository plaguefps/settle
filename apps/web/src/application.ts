import type { Document, HtmlBuilder } from "foldkit/html"
import { type Board } from "@settle/game-model"
import { RoomCode } from "@settle/protocol"
import { Effect, Equivalence, Option, Schema } from "effect"
import { Command, Navigation, Url, type Update } from "foldkit"
import { roomConnection } from "./connections/room"
import { onlineView } from "./lobby-view"
import { init, Model, update } from "./main"
import { Message } from "./message"
import {
	connectionRequest,
	initOnline,
	OnlineModel,
	updateOnline,
	type RoomServices,
} from "./online"
import { view } from "./view"

/** The page's mode. Hot-seat holds a local game; online holds only its seat's view. */
export const AppModel = Schema.Union([Model, OnlineModel])

export type AppModel = typeof AppModel.Type

type Route =
	| { readonly kind: "local" }
	| { readonly kind: "online"; readonly code: Option.Option<RoomCode> }

const roomPath = /^\/r\/([^/]+)\/?$/

/** `/online` starts a room, `/r/<code>` is an invite link, and everything else is hot-seat. */
export const routeOf = (url: Url.Url): Route => {
	if (url.pathname === "/online" || url.pathname === "/online/")
		return { kind: "online", code: Option.none() }

	return Option.match(Option.fromNullishOr(roomPath.exec(url.pathname)), {
		onNone: () => ({ kind: "local" }),
		onSome: match => ({ kind: "online", code: Schema.decodeUnknownOption(RoomCode)(match[1]) }),
	})
}

const originOf = (url: Url.Url) =>
	`${url.protocol}//${url.host}${Option.match(url.port, { onNone: () => "", onSome: port => `:${port}` })}`

const sameRoute = (model: AppModel, route: Route) =>
	model.mode === "local"
		? route.kind === "local"
		: route.kind === "online" &&
			Option.makeEquivalence(Equivalence.strictEqual<string>())(route.code, model.code)

export const LoadUrl = Command.define("LoadUrl", {
	args: { href: Schema.String },
	messages: [Message.CompletedNavigation],
	execute: ({ href }) => Navigation.load(href).pipe(Effect.as(Message.CompletedNavigation())),
})

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- Foldkit owns this callback signature.
export const initApp = (
	board: Board,
	url: Url.Url,
): Update.Return<AppModel, Message, RoomServices> => {
	const route = routeOf(url)

	return route.kind === "local"
		? init(board)
		: { model: initOnline({ origin: originOf(url), code: route.code }) }
}

/**
 * Switching between hot-seat and a room reloads the page, so each mode starts
 * from its own init and no state crosses between them.
 */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- Foldkit owns this callback signature.
export const updateApp = (
	model: AppModel,
	message: Message,
): Update.Return<AppModel, Message, RoomServices> => {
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
		return sameRoute(model, routeOf(message.url))
			? { model }
			: { model, commands: [LoadUrl({ href: Url.toString(message.url) })] }

	return model.mode === "local" ? update(model, message) : updateOnline(model, message)
}

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- Foldkit owns this callback signature.
export const viewApp = (model: AppModel, h: HtmlBuilder<Message>): Document =>
	model.mode === "local" ? view(model, h) : onlineView(model, h)

export const { managedResources, subscriptions } = roomConnection<AppModel>(model =>
	model.mode === "online" ? connectionRequest(model) : Option.none(),
)
