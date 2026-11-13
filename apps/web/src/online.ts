import {
	MaritimeAttempt,
	SeatId,
	TurnToken,
	type PlayerView,
	type SetupAttempt,
	TradeOffer,
	type TurnAttempt,
} from "@settle/game-engine"
import {
	ClaimedSeat,
	ClientMessage,
	CreatedRoom,
	MessageId,
	type Rejection,
	RoomCode,
	RoomRefusal,
	roomPaths,
	View,
	type RoomView,
} from "@settle/protocol"
import { Array, Duration, Effect, Match, Option, Result, Schema } from "effect"
// oxlint-disable effecttsgo/unstable-api-usage -- Foldkit's Http layer provides effect/http's HttpClient.
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import { Command, Dom, Http, ManagedResource, Navigation, type Update } from "foldkit"
import {
	isNewer,
	RoomSocket,
	sendMessage,
	socketUrl,
	type ConnectionRequest,
} from "./connections/room"
import {
	DevelopmentHandUI,
	formatTerms,
	initialUi,
	Message,
	parseDiscard,
	parseTrade,
	TradeContext,
	tradeAttempt,
	UiFields,
} from "./main"

/** The room socket's state as this browser sees it. */
export const Connection = Schema.Union([
	/** No socket: no room yet, or this browser holds no seat in it. */
	Schema.Struct({ kind: Schema.Literal("idle") }),
	Schema.Struct({
		kind: Schema.Literal("connecting"),
		epoch: Schema.Int,
		attempt: Schema.Int,
		/** True once this browser is known to hold a seat, so a failure means retry, not join. */
		seated: Schema.Boolean,
	}),
	Schema.Struct({ kind: Schema.Literal("open"), epoch: Schema.Int }),
	Schema.Struct({ kind: Schema.Literal("waiting"), epoch: Schema.Int, attempt: Schema.Int }),
	/** The room answered `room-unavailable`. Retrying waits for the player. */
	Schema.Struct({ kind: Schema.Literal("unavailable") }),
])

export type Connection = typeof Connection.Type

/** At most one HTTP room request is in flight; claims are never sent in parallel. */
export const RoomRequest = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("none") }),
	Schema.Struct({ kind: Schema.Literal("creating") }),
	Schema.Struct({ kind: Schema.Literal("claiming") }),
])

export type RoomRequest = typeof RoomRequest.Type

/**
 * Online play. The room owns the game; this browser holds only the latest
 * view the room sent its seat, never a `Game` or a `Setup`.
 */
export const OnlineModel = Schema.Struct({
	mode: Schema.Literal("online"),
	...UiFields,
	origin: Schema.String,
	code: Schema.Option(RoomCode),
	request: RoomRequest,
	connection: Connection,
	/** The highest connection epoch used so far. Stale socket events name older epochs. */
	epoch: Schema.Int,
	held: Schema.Option(View),
	nextId: MessageId,
	/** The submit awaiting `Accepted` or `Rejected`. Controls stay disabled until it resolves. */
	pending: Schema.Option(MessageId),
	/** Room-level status: connection loss, refusals, and copy results. */
	notice: Schema.Option(Schema.String),
})

export type OnlineModel = typeof OnlineModel.Type

const host: SeatId = "A"

export const initOnline = ({
	origin,
	code,
}: {
	readonly origin: string
	readonly code: Option.Option<RoomCode>
}): OnlineModel => ({
	mode: "online",
	...initialUi,
	origin,
	code,
	request: { kind: "none" },
	connection: Option.isSome(code)
		? { kind: "connecting", epoch: 1, attempt: 0, seated: false }
		: { kind: "idle" },
	epoch: Option.isSome(code) ? 1 : 0,
	held: Option.none(),
	nextId: 1,
	pending: Option.none(),
	notice: Option.none(),
})

/** What the room connection needs from the model, if anything. */
export const connectionRequest = (model: OnlineModel): Option.Option<ConnectionRequest> => {
	const { connection } = model

	if (Option.isNone(model.code) || (connection.kind !== "connecting" && connection.kind !== "open"))
		return Option.none()

	return Option.some({
		url: socketUrl({ origin: model.origin, code: model.code.value }),
		epoch: connection.epoch,
		open: connection.kind === "open",
	})
}

export const inviteLink = (model: OnlineModel) =>
	Option.map(model.code, code => `${model.origin}/r/${code}`)

/** The player view this browser holds, while the room is in play. */
export const heldPlayer = (model: OnlineModel): Option.Option<PlayerView> =>
	Option.flatMap(model.held, frame =>
		frame.view.kind === "playing" ? Option.some(frame.view.view) : Option.none(),
	)

const reconnectDelay = (attempt: number) =>
	Duration.millis(Math.min(500 * 2 ** (attempt - 1), 8000))

const RefusalBody = Schema.Union([RoomRefusal, Schema.Struct({ kind: Schema.String })])

export const CreateRoom = Command.define("CreateRoom", {
	args: { origin: Schema.String },
	messages: [Message.CreatedRoom, Message.FailedCreateRoom],
	execute: ({ origin }) =>
		Effect.gen(function* () {
			const client = yield* HttpClient.HttpClient
			const response = yield* client.execute(HttpClientRequest.post(`${origin}${roomPaths.create}`))

			if (response.status !== 200) {
				const refusal = yield* HttpClientResponse.schemaBodyJson(RefusalBody)(response)

				return Message.FailedCreateRoom({ reason: refusal.kind })
			}

			const created = yield* HttpClientResponse.schemaBodyJson(CreatedRoom)(response)

			return Message.CreatedRoom({ code: created.code })
		}).pipe(
			Effect.catchCause(() => Effect.succeed(Message.FailedCreateRoom({ reason: "network" }))),
			Effect.provide(Http.layer),
		),
})

export const ClaimSeat = Command.define("ClaimSeat", {
	args: { origin: Schema.String, code: RoomCode, seat: SeatId },
	messages: [Message.ClaimedSeat, Message.RefusedClaim],
	execute: ({ origin, code, seat }) =>
		Effect.gen(function* () {
			const client = yield* HttpClient.HttpClient

			const response = yield* client.execute(
				HttpClientRequest.post(`${origin}${roomPaths.seats(code)}`).pipe(
					HttpClientRequest.bodyJsonUnsafe({ seat }),
				),
			)

			if (response.status !== 200) {
				const refusal = yield* HttpClientResponse.schemaBodyJson(RefusalBody)(response)

				return Message.RefusedClaim({ seat, reason: refusal.kind })
			}

			const claimed = yield* HttpClientResponse.schemaBodyJson(ClaimedSeat)(response)

			return Message.ClaimedSeat({ seat: claimed.seat })
		}).pipe(
			Effect.catchCause(() => Effect.succeed(Message.RefusedClaim({ seat, reason: "network" }))),
			Effect.provide(Http.layer),
		),
})

export const SendFrame = Command.define("SendFrame", {
	args: { message: ClientMessage },
	messages: [Message.SentFrame, Message.FailedSend],
	execute: ({ message }) =>
		sendMessage(message).pipe(
			Effect.as(Message.SentFrame({ id: message.id })),
			Effect.catchCause(() => Effect.succeed(Message.FailedSend({ id: message.id }))),
		),
})

export const WaitToReconnect = Command.define("WaitToReconnect", {
	interrupt: true,
	args: { epoch: Schema.Int, attempt: Schema.Int },
	messages: [Message.ElapsedReconnectDelay],
	execute: ({ epoch, attempt }) =>
		Effect.sleep(reconnectDelay(attempt)).pipe(Effect.as(Message.ElapsedReconnectDelay({ epoch }))),
})

export const ReplaceUrl = Command.define("ReplaceUrl", {
	args: { url: Schema.String },
	messages: [Message.CompletedNavigation],
	execute: ({ url }) => Navigation.replaceUrl(url).pipe(Effect.as(Message.CompletedNavigation())),
})

export const CopyInvite = Command.define("CopyInvite", {
	args: { link: Schema.String },
	messages: [Message.CopiedInvite],
	execute: ({ link }) =>
		Effect.tryPromise(() => navigator.clipboard.writeText(link)).pipe(
			Effect.as(Message.CopiedInvite({ copied: true })),
			Effect.orElseSucceed(() => Message.CopiedInvite({ copied: false })),
		),
})

export const FocusOnline = Command.define("FocusOnline", {
	args: { selector: Schema.String },
	messages: [Message.CompletedPlacementFocus],
	execute: ({ selector }) =>
		Dom.focus(selector, { preventScroll: true }).pipe(
			Effect.ignore,
			Effect.as(Message.CompletedPlacementFocus()),
		),
})

export type RoomServices = ManagedResource.ServiceOf<typeof RoomSocket>

type Return = Update.Return<OnlineModel, Message, RoomServices>

const refusalText = (reason: string) =>
	Match.value(reason).pipe(
		Match.when("no-room", () => "This room does not exist. Check the invite link."),
		Match.when("started", () => "This game has started, so its seats are closed."),
		Match.when("seat-taken", () => "Every seat in this room is taken."),
		Match.when("room-unavailable", () => "This room is unavailable right now. Try again later."),
		Match.when("forbidden-origin", () => "The room refused this page's origin."),
		Match.when("network", () => "Could not reach the server. Check your connection and try again."),
		Match.orElse(reason => `The room refused the request (${reason}).`),
	)

const rejectionText = (reason: Rejection) =>
	Match.value(reason).pipe(
		Match.discriminatorsExhaustive("kind")({
			setup: ({ reason }) =>
				`The room rejected that placement: ${reason.kind}. Choose a current target.`,
			turn: ({ reason }) =>
				`The room rejected that action: ${reason.kind}. Choose a current action.`,
			"wrong-seat": () => "The room rejected that action: it belongs to another seat.",
			"not-host": () => "Only seat A, the host, can start the game.",
			roster: () => "The game needs seats A to C or A to D claimed before it can start.",
			"wrong-phase": () => "The room rejected that action: the game has moved on.",
			malformed: () => "The room could not read that message.",
			"too-large": () => "That message was too large for the room.",
			"room-unavailable": () => "This room is unavailable right now. Try again later.",
		}),
	)

const connect = (model: OnlineModel, attempt: number): OnlineModel => ({
	...model,
	epoch: model.epoch + 1,
	connection: { kind: "connecting", epoch: model.epoch + 1, attempt, seated: true },
})

const wait = (model: OnlineModel, attempt: number, notice: string): Return => ({
	model: {
		...model,
		connection: { kind: "waiting", epoch: model.epoch, attempt },
		pending: Option.none(),
		notice: Option.some(notice),
	},
	commands: [WaitToReconnect({ epoch: model.epoch, attempt })],
})

const error = (model: OnlineModel, text: string): Return => ({
	model: { ...model, placementError: Option.some(text) },
})

const submit = (model: OnlineModel, attempt: SetupAttempt | TurnAttempt): Return => {
	if (model.connection.kind !== "open")
		return error(model, "Not connected to the room. Wait for the connection to return.")

	if (Option.isSome(model.pending))
		return error(model, "Waiting for the room to answer your last action.")
	const id = model.nextId

	return {
		model: { ...model, nextId: id + 1, pending: Option.some(id), placementError: Option.none() },
		commands: [SendFrame({ message: { kind: "submit", id, attempt } })],
	}
}

const tokensEqual = Schema.toEquivalence(TurnToken)

const ownToken = (view: PlayerView) => ({
	generation: view.generation,
	revision: view.revision,
	seat: view.own.id,
})

/** A development draft applies only to the active seat's own current view. */
const developmentContext = (model: OnlineModel, expected: TurnToken) =>
	Option.exists(
		heldPlayer(model),
		view =>
			view.phase.kind !== "terminal" &&
			view.phase.seat === view.own.id &&
			tokensEqual(ownToken(view), expected),
	)

/** A trade draft applies only when this seat's own view offers that context. */
const tradeContext = (model: OnlineModel, context: TradeContext) =>
	Option.exists(heldPlayer(model), view => {
		const turn = view.turn

		if (context.expected.seat !== view.own.id) return false

		return context.kind === "proposal"
			? (turn.kind === "actions" || turn.kind === "proposing") &&
					Array.some(
						turn.proposals,
						proposed =>
							tokensEqual(proposed.expected, context.expected) && proposed.to === context.to,
					)
			: turn.kind === "responding" &&
					Option.isSome(turn.counter) &&
					tokensEqual(turn.counter.value, context.expected) &&
					view.phase.kind === "actions" &&
					Option.exists(view.phase.offer, offer => offer.from === context.to)
	})

const blankFields = { brick: "0", lumber: "0", wool: "0", grain: "0", ore: "0" }

const seatList = (seats: ReadonlyArray<{ readonly id: SeatId; readonly claimed: boolean }>) =>
	Array.join(
		Array.map(
			Array.filter(seats, seat => seat.claimed),
			seat => seat.id,
		),
		", ",
	)

const diceOf = (view: PlayerView) =>
	view.phase.kind === "actions" || view.phase.kind === "discarding"
		? Option.some(view.phase.dice)
		: (view.phase.kind === "moving-robber" || view.phase.kind === "choosing-victim") &&
			  view.phase.timing.kind === "after-roll"
			? Option.some(view.phase.timing.dice)
			: Option.none()

type PlayView = Exclude<RoomView, { kind: "lobby" }>

const piecesOf = (view: PlayView) =>
	view.kind === "placing"
		? {
				roads: view.view.roads,
				buildings: Array.map(view.view.settlements, piece => ({ ...piece, kind: "settlement" })),
			}
		: { roads: view.view.roads, buildings: view.view.buildings }

const playView = (view: Option.Option<RoomView>) =>
	Option.filter(view, (view): view is PlayView => view.kind !== "lobby")

const playerOf = (view: Option.Option<RoomView>) =>
	Option.flatMap(view, view => (view.kind === "playing" ? Option.some(view.view) : Option.none()))

const offerOf = (view: PlayerView) =>
	view.phase.kind === "actions" ? view.phase.offer : Option.none<TradeOffer>()

const offerEqual = Schema.toEquivalence(TradeOffer)

/** Offers are public: a new or changed offer is logged with its terms, and a closed one as closed. */
const offerLines = (old: Option.Option<TradeOffer>, next: Option.Option<TradeOffer>) =>
	Option.match(next, {
		onNone: () => (Option.isSome(old) ? ["The trade offer closed."] : []),
		onSome: offer =>
			Option.exists(old, previous => offerEqual(previous, offer))
				? []
				: [`Seat ${offer.from} offered seat ${offer.to} ${formatTerms(offer.terms)}.`],
	})

const handCounts = (view: PlayerView) =>
	Array.map(view.seats, seat => ({ id: seat.id, count: seat.handCount }))

/** Discards and thefts are public as counts: who lost cards, how many, and who stole. */
const countLines = (old: PlayerView, next: PlayerView) => {
	const before = handCounts(old)

	const changes = Array.filterMap(handCounts(next), seat =>
		Option.match(
			Array.findFirst(before, previous => previous.id === seat.id),
			{
				onNone: () => Result.failVoid,
				onSome: previous =>
					previous.count === seat.count
						? Result.failVoid
						: Result.succeed({ id: seat.id, delta: seat.count - previous.count }),
			},
		),
	)

	if (old.phase.kind === "discarding")
		return Array.map(
			Array.filter(changes, change => change.delta < 0),
			change => `Seat ${change.id} discarded ${-change.delta} cards.`,
		)

	if (old.phase.kind === "choosing-victim" && next.phase.kind !== "choosing-victim") {
		const thief = old.phase.seat

		return Option.match(
			Array.findFirst(changes, change => change.delta === -1),
			{
				onNone: () => [`Seat ${thief} stole nothing.`],
				onSome: victim => [`Seat ${thief} stole 1 card from seat ${victim.id}.`],
			},
		)
	}

	return []
}

const turnLines = (old: PlayerView, next: PlayerView) => [
	...countLines(old, next),
	...Option.toArray(
		Option.flatMap(
			old.phase.kind === "awaiting-roll" ? Option.some(old.phase.seat) : Option.none(),
			seat =>
				Option.map(
					diceOf(next),
					dice => `Seat ${seat} rolled ${dice[0]} + ${dice[1]} = ${dice[0] + dice[1]}.`,
				),
		),
	),
	...offerLines(offerOf(old), offerOf(next)),
	...(old.robber !== next.robber ? [`The robber moved to ${next.robber}.`] : []),
	...(old.phase.kind !== "awaiting-roll" &&
	old.phase.kind !== "terminal" &&
	next.phase.kind === "awaiting-roll" &&
	old.phase.seat !== next.phase.seat
		? [`Seat ${old.phase.seat} ended turn. Seat ${next.phase.seat} to roll.`]
		: []),
	...Option.toArray(
		Option.map(
			Option.filter(next.winner, () => Option.isNone(old.winner)),
			winner => `Seat ${winner.seat} wins with ${winner.total} points.`,
		),
	),
]

/** Public log lines for the change between two views of the same room. */
export const describeChange = ({
	before,
	after,
}: {
	readonly before: Option.Option<RoomView>
	readonly after: RoomView
}): ReadonlyArray<string> => {
	const wasLobby = Option.exists(before, view => view.kind === "lobby")

	if (after.kind === "lobby")
		return Option.exists(
			before,
			view => view.kind === "lobby" && seatList(view.seats) === seatList(after.seats),
		)
			? []
			: [`Seats claimed: ${seatList(after.seats)}.`]

	const was = Option.match(playView(before), {
		onNone: () => ({ roads: [], buildings: [] }),
		onSome: piecesOf,
	})

	const now = piecesOf(after)

	return [
		...(wasLobby ? ["The game started. Initial placement begins with seat A."] : []),
		...Array.map(
			Array.filter(
				now.buildings,
				piece =>
					!Array.some(was.buildings, old => old.vertex === piece.vertex && old.kind === piece.kind),
			),
			piece => `Seat ${piece.seat} placed a ${piece.kind} at ${piece.vertex}.`,
		),
		...Array.map(
			Array.filter(now.roads, piece => !Array.some(was.roads, old => old.edge === piece.edge)),
			piece => `Seat ${piece.seat} placed a road at ${piece.edge}.`,
		),
		...(Option.exists(before, view => view.kind === "placing") && after.kind === "playing"
			? ["Initial placement complete."]
			: []),
		...Option.match(Option.all([playerOf(before), playerOf(Option.some(after))]), {
			onNone: () => [],
			onSome: ([old, next]) => turnLines(old, next),
		}),
	]
}

const focusFor = (view: RoomView) => {
	if (view.kind === "lobby") return "#online-status"

	if (view.kind === "placing")
		return view.view.progress.kind === "waiting" ? "#setup-status" : "#placement-target"

	switch (view.view.turn.kind) {
		case "actions":
			return "#maritime-pair"
		case "responding":
			return "#trade-close-recipient"
		case "awaiting-roll":
			return "#roll"
		case "discarding":
			return "#discard-brick"
		case "free-roads":
		case "moving-robber":
			return "#placement-target"
		case "choosing-victim":
			return "#victim-0"
		default:
			return "#turn-status"
	}
}

/** Replaces the held view and drops drafts captured from the one it replaces. */
const receive = (model: OnlineModel, frame: View): Return => {
	if (!isNewer({ held: model.held, incoming: frame })) return { model }
	const before = Option.map(model.held, held => held.view)
	const turn = frame.view.kind === "playing" ? Option.some(frame.view.view.turn) : Option.none()

	return {
		model: {
			...model,
			held: Option.some(frame),
			developmentHand: Option.none(),
			tradeDraft: Option.none(),
			selectedMaritime: Option.none(),
			selectedAttempt: Option.none(),
			placementError: Option.none(),
			discardDraft: Option.flatMap(turn, turn =>
				turn.kind === "discarding"
					? Option.some({ expected: turn.expected, fields: blankFields })
					: Option.none(),
			),
			log: [...model.log, ...describeChange({ before, after: frame.view })].slice(-10),
		},
	}
}

const reply = (model: OnlineModel, id: Option.Option<number>) =>
	Option.isSome(id) && Option.exists(model.pending, pending => pending === id.value)

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- Foldkit owns this callback signature.
export const updateOnline = (model: OnlineModel, message: Message): Return =>
	Message.match<Return>(message, {
		ClickedCreateRoom: () =>
			Option.isSome(model.code) || model.request.kind !== "none"
				? { model }
				: {
						model: { ...model, request: { kind: "creating" }, notice: Option.none() },
						commands: [CreateRoom({ origin: model.origin })],
					},
		CreatedRoom: ({ code }) =>
			model.request.kind !== "creating"
				? { model }
				: {
						model: connect({ ...model, code: Option.some(code), request: { kind: "none" } }, 0),
						commands: [ReplaceUrl({ url: `/r/${code}` })],
					},
		FailedCreateRoom: ({ reason }) =>
			model.request.kind !== "creating"
				? { model }
				: {
						model: {
							...model,
							request: { kind: "none" },
							notice: Option.some(`Could not create a room. ${refusalText(reason)}`),
						},
					},
		ClickedJoin: () =>
			Option.isNone(model.code) || model.request.kind !== "none" || model.connection.kind !== "idle"
				? { model }
				: {
						model: { ...model, request: { kind: "claiming" }, notice: Option.none() },
						commands: [ClaimSeat({ origin: model.origin, code: model.code.value, seat: "B" })],
					},
		ClaimedSeat: () =>
			model.request.kind !== "claiming"
				? { model }
				: { model: connect({ ...model, request: { kind: "none" } }, 0) },
		RefusedClaim: ({ reason }) =>
			model.request.kind !== "claiming"
				? { model }
				: {
						model: {
							...model,
							request: { kind: "none" },
							notice: Option.some(refusalText(reason)),
						},
					},
		ClickedStart: () => {
			if (
				Option.isSome(model.pending) ||
				model.connection.kind !== "open" ||
				!Option.exists(
					model.held,
					frame => frame.view.kind === "lobby" && frame.view.viewer === host,
				)
			)
				return { model }
			const id = model.nextId

			return {
				model: { ...model, nextId: id + 1, pending: Option.some(id), notice: Option.none() },
				commands: [SendFrame({ message: { kind: "start", id } })],
			}
		},
		ClickedReconnect: () =>
			model.connection.kind === "waiting" || model.connection.kind === "unavailable"
				? { model: connect({ ...model, notice: Option.none() }, 0) }
				: { model },
		ClickedCopyInvite: () =>
			Option.match(inviteLink(model), {
				onNone: () => ({ model }),
				onSome: link => ({ model, commands: [CopyInvite({ link })] }),
			}),
		CopiedInvite: ({ copied }) => ({
			model: {
				...model,
				notice: Option.some(
					copied ? "Invite link copied." : "Copy failed. Select the link and copy it.",
				),
			},
		}),
		OpenedSocket: ({ epoch }) =>
			model.connection.kind !== "connecting" || model.connection.epoch !== epoch
				? { model }
				: {
						model: {
							...model,
							connection: { kind: "open", epoch },
							notice:
								model.connection.attempt > 0 || Option.isSome(model.held)
									? Option.some("Connected to the room.")
									: Option.none(),
						},
					},
		FailedSocket: ({ epoch }) => {
			// A model restored while open (a hot reload) re-acquires its socket; a failure there is a drop.
			if (model.connection.kind === "open" && model.connection.epoch === epoch)
				return wait(model, 1, "Connection lost. Reconnecting.")

			if (model.connection.kind !== "connecting" || model.connection.epoch !== epoch)
				return { model }

			// A first connection without a seat cookie for this room fails; this browser must join.
			if (!model.connection.seated && Option.isNone(model.held))
				return { model: { ...model, connection: { kind: "idle" } } }

			return wait(
				model,
				model.connection.attempt + 1,
				`Could not reach the room. Retrying (attempt ${model.connection.attempt + 1}).`,
			)
		},
		ReleasedSocket: () => ({ model }),
		ClosedSocket: ({ epoch, code, reason }) => {
			if (model.connection.kind !== "open" || model.connection.epoch !== epoch) return { model }

			if (reason === "room-unavailable")
				return {
					model: {
						...model,
						connection: { kind: "unavailable" },
						pending: Option.none(),
						notice: Option.some(refusalText("room-unavailable")),
					},
				}

			if (code === 1008)
				return {
					model: {
						...model,
						connection: { kind: "idle" },
						pending: Option.none(),
						notice: Option.some("The room did not recognise this browser's seat."),
					},
				}

			return wait(model, 1, "Connection lost. Reconnecting.")
		},
		ElapsedReconnectDelay: ({ epoch }) =>
			model.connection.kind !== "waiting" || model.connection.epoch !== epoch
				? { model }
				: { model: connect(model, model.connection.attempt) },
		ReceivedFrame: ({ epoch, message }) => {
			if (model.connection.kind !== "open" || model.connection.epoch !== epoch) return { model }

			switch (message.kind) {
				case "view":
					return receive(model, message)
				case "accepted":
					return !reply(model, Option.some(message.id))
						? { model }
						: {
								model: { ...model, pending: Option.none() },
								commands: Option.toArray(
									Option.map(model.held, frame => FocusOnline({ selector: focusFor(frame.view) })),
								),
							}
				case "rejected": {
					const settled: OnlineModel = {
						...model,
						pending: reply(model, message.id) ? Option.none() : model.pending,
						placementError: Option.some(rejectionText(message.reason)),
					}

					return {
						model:
							message.reason.kind === "room-unavailable"
								? {
										...settled,
										connection: { kind: "unavailable" },
										notice: Option.some(refusalText("room-unavailable")),
									}
								: settled,
					}
				}
			}
		},
		ReceivedMalformedFrame: ({ epoch }) =>
			model.connection.kind !== "open" || model.connection.epoch !== epoch
				? { model }
				: error(model, "The room sent a frame this page cannot read. Reload to continue."),
		SentFrame: () => ({ model }),
		FailedSend: ({ id }) =>
			!reply(model, Option.some(id))
				? { model }
				: error(
						{ ...model, pending: Option.none() },
						"Not connected to the room. Your action was not sent.",
					),
		AttemptedTurn: ({ attempt }) => submit(model, attempt),
		AttemptedPlacement: ({ attempt }) => submit(model, attempt.attempt),
		SubmittedDiscard: ({ draft }) =>
			Result.match(parseDiscard(draft.fields), {
				onFailure: () => error(model, "Enter a whole number for every resource."),
				onSuccess: cards => submit(model, { kind: "discard", expected: draft.expected, cards }),
			}),
		SubmittedTrade: ({ draft }) => {
			if (
				Option.isNone(model.tradeDraft) ||
				!Schema.toEquivalence(TradeContext)(model.tradeDraft.value.context, draft.context) ||
				!tradeContext(model, draft.context)
			)
				return { model }

			return Result.match(parseTrade(draft), {
				onFailure: () => error(model, "Enter whole card counts from 0 to 19 for every resource."),
				onSuccess: terms => submit(model, tradeAttempt({ draft, terms })),
			})
		},
		SubmittedDevelopment: ({ draft }) =>
			!developmentContext(model, draft.expected) ||
			Option.isNone(model.developmentHand) ||
			!Schema.toEquivalence(DevelopmentHandUI)(model.developmentHand.value, draft) ||
			Option.isNone(draft.choice)
				? { model }
				: submit(model, draft.choice.value),
		RevealedDevelopment: ({ expected }) =>
			!developmentContext(model, expected)
				? { model }
				: {
						model: {
							...model,
							developmentEpoch: model.developmentEpoch + 1,
							developmentHand: Option.some({
								id: model.developmentEpoch + 1,
								expected,
								choice: Option.none(),
							}),
						},
					},
		ConcealedDevelopment: ({ expected }) =>
			!developmentContext(model, expected)
				? { model }
				: { model: { ...model, developmentHand: Option.none() } },
		ChoseDevelopment: ({ id, expected, choice }) =>
			!developmentContext(model, expected) ||
			Option.isNone(model.developmentHand) ||
			model.developmentHand.value.id !== id
				? { model }
				: { model: { ...model, developmentHand: Option.some({ id, expected, choice }) } },
		CancelledDevelopment: ({ id, expected }) =>
			!developmentContext(model, expected) ||
			Option.isNone(model.developmentHand) ||
			model.developmentHand.value.id !== id
				? { model }
				: {
						model: {
							...model,
							developmentEpoch: model.developmentEpoch + 1,
							developmentHand: Option.some({
								id: model.developmentEpoch + 1,
								expected,
								choice: Option.none(),
							}),
						},
					},
		OpenedTrade: ({ context }) =>
			!tradeContext(model, context)
				? { model }
				: {
						model: {
							...model,
							tradeDraft: Option.some({ context, give: blankFields, receive: blankFields }),
						},
						commands: [FocusOnline({ selector: "#trade-give-lumber" })],
					},
		EditedTrade: ({ context, side, resource, value }) => {
			if (
				!tradeContext(model, context) ||
				Option.isNone(model.tradeDraft) ||
				!Schema.toEquivalence(TradeContext)(model.tradeDraft.value.context, context)
			)
				return { model }
			const draft = model.tradeDraft.value

			return {
				model: {
					...model,
					tradeDraft: Option.some({ ...draft, [side]: { ...draft[side], [resource]: value } }),
				},
			}
		},
		SelectedMaritime: ({ attempt }) => ({
			model: {
				...model,
				selectedMaritime: Option.filter(attempt, attempt =>
					Option.exists(
						heldPlayer(model),
						view =>
							view.turn.kind === "actions" &&
							Array.some(view.turn.maritime, offered =>
								Schema.toEquivalence(MaritimeAttempt)(attempt, offered),
							),
					),
				),
			},
		}),
		EditedDiscard: ({ expected, resource, value }) => {
			if (
				!Option.exists(
					heldPlayer(model),
					view => view.turn.kind === "discarding" && tokensEqual(view.turn.expected, expected),
				)
			)
				return { model }

			const fields =
				Option.isSome(model.discardDraft) &&
				tokensEqual(model.discardDraft.value.expected, expected)
					? model.discardDraft.value.fields
					: blankFields

			return {
				model: {
					...model,
					discardDraft: Option.some({ expected, fields: { ...fields, [resource]: value } }),
				},
			}
		},
		SelectedTarget: ({ attempt }) => ({ model: { ...model, selectedAttempt: attempt } }),
		SelectedBuildKind: ({ kind }) => ({
			model: { ...model, buildKind: kind, selectedAttempt: Option.none() },
		}),
		ToggledTopology: ({ isChecked }) => ({ model: { ...model, isTopologyVisible: isChecked } }),
		FailedBoardRendering: ({ message }) => ({
			model: { ...model, renderError: Option.some(message) },
		}),
		FinishedBoardAnimation: ({ id }) => ({
			model: {
				...model,
				animationRequests: Array.filter(model.animationRequests, request => request.id !== id),
			},
		}),
		CompletedPlacementFocus: () => ({ model }),
		CompletedNavigation: () => ({ model }),
		RequestedUrl: () => ({ model }),
		ChangedUrl: () => ({ model }),
		ClickedNewBoard: () => ({ model }),
		ClickedRestart: () => ({ model }),
		SelectedSeatCount: () => ({ model }),
		CompletedDeck: () => ({ model }),
		FailedDeck: () => ({ model }),
		CompletedRoll: () => ({ model }),
		FailedRoll: () => ({ model }),
		CompletedTheft: () => ({ model }),
		FailedTheft: () => ({ model }),
		CompletedGenerateBoard: () => ({ model }),
		FailedGenerateBoard: () => ({ model }),
	})
