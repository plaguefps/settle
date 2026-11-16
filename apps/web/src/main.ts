import {
	PlayDevelopmentAttempt,
	actingSeat,
	projectDraw,
	projectFor,
	DeckRequest,
	DevelopmentDeck,
	standardDeck,
	resolveDevelopmentDeck,
	failDevelopmentDeck,
} from "@settle/game-engine"
import {
	CardVector,
	TradeTerms,
	ProposalContext,
	SeatId,
	MaritimeAttempt,
	TurnToken,
	TheftRequest,
	TheftIndex,
	resolveTheft,
	failTheft,
	SeatCount,
	Setup,
	SetupGeneration,
	Game,
	TurnAttempt,
	Dice,
	RollRequest,
	attemptPlacement,
	createSetup,
	projectSetup,
	startGame,
	attemptTurn,
	resolveRoll,
	failRoll,
} from "@settle/game-engine"
import { Resource, Board, Seed, createBaseBoard } from "@settle/game-model"
import { MessageId, RoomCode, ServerMessage } from "@settle/protocol"
import { Array, Effect, Match, Option, Record, Random, Result, Schema, String } from "effect"
import { Command, Url, type Runtime, type Update } from "foldkit"
import * as Dom from "foldkit/dom"
import { defineMessageUnion } from "foldkit/message"
import { UrlRequest } from "foldkit/navigation"
import { BoardAnimation, BoardAnimationFinished, BoardAttempt } from "./board-renderer"

export const Session = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("placing"), setup: Setup }),
	Schema.Struct({ kind: Schema.Literal("playing"), game: Game }),
])

export type Session = typeof Session.Type

export const current = (session: Session) =>
	session.kind === "placing" ? session.setup : session.game

export const localView = (game: Game) => projectFor({ game, viewer: actingSeat({ game }) })

export const BoardRequest = Schema.Struct({ generation: SetupGeneration, seed: Seed })

export type BoardRequest = typeof BoardRequest.Type

export const DiscardDraft = Schema.Struct({
	expected: TurnToken,
	fields: Schema.Record(Resource, Schema.String),
})

export type DiscardDraft = typeof DiscardDraft.Type

export const TradeContext = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("proposal"), ...ProposalContext.fields }),
	Schema.Struct({ kind: Schema.Literal("counter"), expected: TurnToken, to: SeatId }),
])

export type TradeContext = typeof TradeContext.Type

export const TradeDraft = Schema.Struct({
	context: TradeContext,
	give: Schema.Record(Resource, Schema.String),
	receive: Schema.Record(Resource, Schema.String),
})

export type TradeDraft = typeof TradeDraft.Type

export const parseTrade = (draft: TradeDraft) =>
	Result.flatMap(parseDiscard(draft.give), give =>
		Result.flatMap(parseDiscard(draft.receive), receive =>
			Schema.decodeResult(TradeTerms)({ give, receive }),
		),
	)

export const tradeAttempt = ({
	draft,
	terms,
}: {
	readonly draft: TradeDraft
	readonly terms: TradeTerms
}): TurnAttempt =>
	draft.context.kind === "proposal"
		? { kind: "propose-trade", expected: draft.context.expected, to: draft.context.to, terms }
		: { kind: "counter-trade", expected: draft.context.expected, terms }

const contextEqual = Schema.toEquivalence(TradeContext)

const currentTradeContext = (model: Model, context: TradeContext) => {
	if (Option.isSome(model.pendingBoard) || model.session.kind !== "playing") return false
	const view = projectFor({ game: model.session.game, viewer: context.expected.seat })
	const turn = view.turn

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
}

const developmentContext = (model: Model, expected: TurnToken) =>
	Option.isNone(model.pendingBoard) &&
	model.session.kind === "playing" &&
	model.session.game.progress.kind === "running" &&
	tokensEqual(
		{
			generation: model.session.game.generation,
			revision: model.session.game.revision,
			seat: model.session.game.progress.turn.seat,
		},
		expected,
	)

const tokensEqual = Schema.toEquivalence(TurnToken)

const blankFields = { brick: "0", lumber: "0", wool: "0", grain: "0", ore: "0" }

export const parseDiscard = (fields: DiscardDraft["fields"]) =>
	Schema.decodeUnknownResult(CardVector)(
		Record.fromEntries(
			Array.map(Resource.literals, resource => [
				resource,
				/^(0|[1-9][0-9]*)$/.test(fields[resource]) ? Number(fields[resource]) : NaN,
			]),
		),
	)

export const DevelopmentHandUI = Schema.Struct({
	id: Schema.Int,
	expected: TurnToken,
	choice: Schema.Option(PlayDevelopmentAttempt),
})

export type DevelopmentHandUI = typeof DevelopmentHandUI.Type

/** Presentation state that hot-seat and online play keep beside their own game state. */
export const UiFields = {
	developmentEpoch: Schema.Int,
	developmentHand: Schema.Option(DevelopmentHandUI),
	tradeDraft: Schema.Option(TradeDraft),
	selectedMaritime: Schema.Option(MaritimeAttempt),
	discardDraft: Schema.Option(DiscardDraft),
	animationRequests: Schema.Array(BoardAnimation),
	placementError: Schema.Option(Schema.String),
	selectedAttempt: Schema.Option(BoardAttempt),
	buildKind: Schema.Literals(["road", "settlement", "city"]),
	log: Schema.Array(Schema.String),
	isTopologyVisible: Schema.Boolean,
	renderError: Schema.Option(Schema.String),
}

export const initialUi = {
	developmentEpoch: 0,
	developmentHand: Option.none(),
	discardDraft: Option.none(),
	tradeDraft: Option.none(),
	selectedMaritime: Option.none(),
	animationRequests: [],
	placementError: Option.none(),
	selectedAttempt: Option.none(),
	buildKind: "road",
	log: [],
	isTopologyVisible: false,
	renderError: Option.none(),
} as const

/** Local hot-seat play. The browser runs the engine for every seat at one screen. */
export const Model = Schema.Struct({
	mode: Schema.Literal("local"),
	...UiFields,
	session: Session,
	pendingBoard: Schema.Option(BoardRequest),
})

export type Model = typeof Model.Type

export const Message = defineMessageUnion({
	RevealedDevelopment: { expected: TurnToken },
	ConcealedDevelopment: { expected: TurnToken },
	ChoseDevelopment: {
		id: Schema.Int,
		expected: TurnToken,
		choice: Schema.Option(PlayDevelopmentAttempt),
	},
	CancelledDevelopment: { id: Schema.Int, expected: TurnToken },
	SubmittedDevelopment: { draft: DevelopmentHandUI },
	OpenedTrade: { context: TradeContext },
	EditedTrade: {
		context: TradeContext,
		side: Schema.Literals(["give", "receive"]),
		resource: Resource,
		value: Schema.String,
	},
	SubmittedTrade: { draft: TradeDraft },
	SelectedMaritime: { attempt: Schema.Option(MaritimeAttempt) },
	EditedDiscard: { expected: TurnToken, resource: Resource, value: Schema.String },
	SubmittedDiscard: { draft: DiscardDraft },
	CompletedTheft: { request: TheftRequest, cardIndex: TheftIndex },
	FailedTheft: { request: TheftRequest },
	ClickedNewBoard: {},
	ClickedRestart: {},
	SelectedSeatCount: { seatCount: SeatCount },
	SelectedTarget: { attempt: Schema.Option(BoardAttempt) },
	SelectedBuildKind: { kind: Model.fields.buildKind },
	CompletedPlacementFocus: {},
	AttemptedPlacement: { attempt: BoardAttempt },
	AttemptedTurn: { attempt: TurnAttempt },
	CompletedDeck: { request: DeckRequest, deck: DevelopmentDeck },
	FailedDeck: { request: DeckRequest },
	CompletedRoll: { request: RollRequest, dice: Dice },
	FailedRoll: { request: RollRequest },
	CompletedGenerateBoard: { request: BoardRequest, board: Board },
	FailedGenerateBoard: { request: BoardRequest },
	ToggledTopology: { isChecked: Schema.Boolean },
	FailedBoardRendering: { message: Schema.String },
	FinishedBoardAnimation: BoardAnimationFinished.fields,
	ClickedCreateRoom: {},
	CreatedRoom: { code: RoomCode },
	FailedCreateRoom: { reason: Schema.String },
	ClickedJoin: {},
	ClaimedSeat: { seat: SeatId },
	RefusedClaim: { seat: SeatId, reason: Schema.String },
	ClickedStart: {},
	ClickedRemove: { seat: SeatId },
	ClickedReconnect: {},
	ClickedReloadRoom: {},
	ClickedCopyInvite: {},
	CopiedInvite: { copied: Schema.Boolean },
	OpenedSocket: { epoch: Schema.Int },
	FailedSocket: { epoch: Schema.Int },
	ReleasedSocket: {},
	ReceivedFrame: { epoch: Schema.Int, message: ServerMessage },
	ReceivedMalformedFrame: { epoch: Schema.Int },
	ClosedSocket: { epoch: Schema.Int, code: Schema.Int, reason: Schema.String },
	ElapsedReconnectDelay: { epoch: Schema.Int },
	SentFrame: { id: MessageId },
	FailedSend: { id: MessageId, reason: Schema.Literals(["not-connected", "encode"]) },
	TimedOutReply: { id: MessageId },
	HeldConnection: { epoch: Schema.Int },
	RequestedUrl: { request: UrlRequest },
	ChangedUrl: { url: Url.Url },
	CompletedNavigation: {},
})

export type Message = typeof Message.Type

export const GenerateBoard = Command.define("GenerateBoard", {
	interrupt: true,
	args: { request: BoardRequest },
	messages: [Message.CompletedGenerateBoard, Message.FailedGenerateBoard],
	execute: ({ request }) =>
		createBaseBoard({ seed: request.seed }).pipe(
			Effect.map(board => Message.CompletedGenerateBoard({ request, board })),
			Effect.catchCause(() => Effect.succeed(Message.FailedGenerateBoard({ request }))),
		),
})

export const ShuffleDeck = Command.define("ShuffleDeck", {
	interrupt: true,
	args: { request: DeckRequest },
	messages: [Message.CompletedDeck, Message.FailedDeck],
	execute: ({ request }) =>
		Random.shuffle(standardDeck()).pipe(
			Effect.map(deck => Message.CompletedDeck({ request, deck })),
			Effect.catchCause(() => Effect.succeed(Message.FailedDeck({ request }))),
		),
})

export const RollDice = Command.define("RollDice", {
	interrupt: true,
	args: { request: RollRequest },
	messages: [Message.CompletedRoll, Message.FailedRoll],
	execute: ({ request }) =>
		Effect.gen(function* () {
			const first = yield* Random.nextIntBetween(1, 6)
			const second = yield* Random.nextIntBetween(1, 6)
			const dice = yield* Schema.decodeUnknownEffect(Dice)([first, second])

			return Message.CompletedRoll({ request, dice })
		}).pipe(Effect.catchCause(() => Effect.succeed(Message.FailedRoll({ request })))),
})

export const DrawTheft = Command.define("DrawTheft", {
	interrupt: true,
	args: { request: TheftRequest },
	messages: [Message.CompletedTheft, Message.FailedTheft],
	execute: ({ request }) =>
		Effect.gen(function* () {
			const index = yield* Random.nextIntBetween(0, request.cardCount - 1)
			const cardIndex = yield* Schema.decodeEffect(TheftIndex)(index)

			return Message.CompletedTheft({ request, cardIndex })
		}).pipe(Effect.catchCause(() => Effect.succeed(Message.FailedTheft({ request })))),
})

export const FocusPlacement = Command.define("FocusPlacement", {
	args: { selector: Schema.String },
	messages: [Message.CompletedPlacementFocus],
	execute: ({ selector }) =>
		Dom.focus(selector, { preventScroll: true }).pipe(
			Effect.ignore,
			Effect.as(Message.CompletedPlacementFocus()),
		),
})

export const init: Runtime.ApplicationInit<Model, Message, Board> = board => ({
	model: {
		mode: "local",
		...initialUi,
		session: { kind: "placing", setup: createSetup({ board, seatCount: 3, generation: 0 }) },
		pendingBoard: Option.none(),
	},
})

const error = (model: Model, text: string) => ({
	model: { ...model, placementError: Option.some(text) },
})

const append = (model: Model, text: string) => [...model.log, text].slice(-10)

const focusFor = (session: Session): string => {
	if (session.kind === "placing") return "#placement-target"
	const draw = projectDraw({ game: session.game })

	if (Option.isSome(draw))
		return draw.value.kind === "theft-failed" && draw.value.recovery.kind === "retry"
			? "#retry-theft"
			: "#turn-status"

	switch (localView(session.game).turn.kind) {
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

const accepted = (model: Model, session: Session, text: string): Update.Return<Model, Message> => ({
	model: {
		...model,
		developmentHand: Option.none(),
		tradeDraft: Option.none(),
		discardDraft:
			session.kind === "playing" &&
			session.game.progress.kind === "running" &&
			session.game.progress.activity.kind === "discarding"
				? Option.some({
						expected: {
							generation: session.game.generation,
							revision: session.game.revision,
							seat: session.game.progress.activity.queue.actor,
						},
						fields: blankFields,
					})
				: Option.none(),
		session,
		selectedMaritime: Option.none(),
		selectedAttempt: Option.none(),
		placementError: Option.none(),
		log: append(model, text),
	},
	commands: [FocusPlacement({ selector: focusFor(session) })],
})

const reset = (model: Model, seatCount: SeatCount): Model => {
	const state = current(model.session)

	if (state.generation === Number.MAX_SAFE_INTEGER)
		return {
			...model,
			placementError: Option.some("Session generation exhausted. Reload to restart."),
		}

	return {
		...model,
		session: {
			kind: "placing",
			setup: createSetup({ board: state.board, seatCount, generation: state.generation + 1 }),
		},
		pendingBoard: Option.none(),
		developmentHand: Option.none(),
		discardDraft: Option.none(),
		tradeDraft: Option.none(),
		selectedMaritime: Option.none(),
		selectedAttempt: Option.none(),
		animationRequests: [],
		log: [],
		placementError: Option.none(),
	}
}

const requestsEqual = Schema.toEquivalence(BoardRequest)

const pendingMatches = (model: Model, request: BoardRequest) =>
	Option.isSome(model.pendingBoard) && requestsEqual(model.pendingBoard.value, request)

export const formatTerms = (terms: TradeTerms) =>
	`give ${formatCards(terms.give)}; request ${formatCards(terms.receive)}`

const formatCards = (cards: CardVector) =>
	Array.join(
		Array.map(
			Array.filter(Resource.literals, resource => cards[resource] > 0),
			resource => `${cards[resource]} ${resource}`,
		),
		", ",
	)

const turn = (model: Model, attempt: TurnAttempt): Update.Return<Model, Message> => {
	if (Option.isSome(model.pendingBoard))
		return error(model, "Board generation is pending. Wait or restart.")

	if (model.session.kind !== "playing") return error(model, "Finish initial placement first.")
	const game = model.session.game
	const result = attemptTurn({ game, attempt })

	if (result.kind === "rejected")
		return error(model, `Action rejected: ${result.reason.kind}. Choose a current legal action.`)

	if (result.game.progress.kind === "deck-pending")
		return {
			model: {
				...model,
				session: { kind: "playing", game: result.game },
				developmentHand: Option.none(),
				placementError: Option.none(),
			},
			commands: [
				ShuffleDeck({ request: result.game.progress.request }),
				FocusPlacement({ selector: "#turn-status" }),
			],
		}

	if (
		result.game.progress.kind === "running" &&
		result.game.progress.activity.kind === "roll-pending"
	)
		return {
			model: {
				...model,
				session: { kind: "playing", game: result.game },
				developmentHand: Option.none(),
				selectedAttempt: Option.none(),
				placementError: Option.none(),
			},
			commands: [RollDice({ request: result.game.progress.activity.request })],
		}

	if (
		result.game.progress.kind === "running" &&
		result.game.progress.activity.kind === "theft-pending"
	)
		return {
			model: {
				...model,
				session: { kind: "playing", game: result.game },
				developmentHand: Option.none(),
				discardDraft: Option.none(),
				tradeDraft: Option.none(),
				selectedMaritime: Option.none(),
				selectedAttempt: Option.none(),
				placementError: Option.none(),
			},
			commands: [
				DrawTheft({ request: result.game.progress.activity.request }),
				FocusPlacement({ selector: "#turn-status" }),
			],
		}

	return accepted(
		model,
		{ kind: "playing", game: result.game },
		Match.value(attempt).pipe(
			Match.when(
				{ kind: "buy-development" },
				attempt =>
					`Seat ${attempt.expected.seat} bought a development card. Reveal your hand to inspect it.`,
			),
			Match.when(
				{ kind: "free-road" },
				attempt => `Seat ${attempt.expected.seat} placed a free road.`,
			),
			Match.whenOr(
				{ kind: "play-knight" },
				{ kind: "play-road-building" },
				{ kind: "play-monopoly" },
				{ kind: "play-year-of-plenty" },
				attempt => `Seat ${attempt.expected.seat} played ${String.slice(5)(attempt.kind)}.`,
			),
			Match.whenOr(
				{ kind: "propose-trade" },
				{ kind: "counter-trade" },
				attempt =>
					`Seat ${attempt.expected.seat} offered seat ${result.game.progress.kind === "running" && result.game.progress.activity.kind === "ready" && Option.isSome(result.game.progress.activity.offer) ? result.game.progress.activity.offer.value.to : ""} ${formatTerms(attempt.terms)}. No cards moved.`,
			),
			Match.whenOr(
				{ kind: "accept-trade" },
				{ kind: "close-trade" },
				attempt =>
					`Seat ${attempt.expected.seat} ${attempt.kind === "accept-trade" ? "accepted" : "closed"} ${game.progress.kind === "running" && game.progress.activity.kind === "ready" && Option.isSome(game.progress.activity.offer) ? `seat ${game.progress.activity.offer.value.from} to seat ${game.progress.activity.offer.value.to}: ${formatTerms(game.progress.activity.offer.value.terms)}` : "trade"}. ${attempt.kind === "accept-trade" ? "Both payments transferred. Bank unchanged." : "No cards moved."}`,
			),
			Match.when(
				{ kind: "maritime" },
				attempt =>
					// Accepted maritime attempts retain the validated actor in both game snapshots.
					`Seat ${attempt.expected.seat} traded ${Option.getOrThrow(Array.findFirst(game.seats, seat => seat.id === attempt.expected.seat)).hand[attempt.give] - Option.getOrThrow(Array.findFirst(result.game.seats, seat => seat.id === attempt.expected.seat)).hand[attempt.give]} ${attempt.give} for 1 ${attempt.receive}.`,
			),
			Match.when(
				{ kind: "build" },
				attempt =>
					`Seat ${attempt.expected.seat} bought ${attempt.target.kind}. Payment returned to bank.`,
			),
			Match.when({ kind: "end-turn" }, attempt => `Seat ${attempt.expected.seat} ended turn.`),
			Match.orElse(attempt => `Seat ${attempt.expected.seat} completed ${attempt.kind}.`),
		),
	)
}

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- Foldkit owns this callback signature.
export const update = (model: Model, message: Message) =>
	Message.match<Update.Return<Model, Message>>(message, {
		RevealedDevelopment: ({ expected }) => {
			if (!developmentContext(model, expected)) return { model }

			return {
				model: {
					...model,
					developmentEpoch: model.developmentEpoch + 1,
					developmentHand: Option.some({
						id: model.developmentEpoch + 1,
						expected,
						choice: Option.none(),
					}),
				},
			}
		},
		ConcealedDevelopment: ({ expected }) =>
			!developmentContext(model, expected)
				? { model }
				: { model: { ...model, developmentHand: Option.none() } },
		ChoseDevelopment: ({ id, expected, choice }) => {
			if (
				!developmentContext(model, expected) ||
				Option.isNone(model.developmentHand) ||
				model.developmentHand.value.id !== id ||
				!tokensEqual(model.developmentHand.value.expected, expected)
			)
				return { model }

			return {
				model: { ...model, developmentHand: Option.some({ id, expected, choice }) },
				commands: Option.isNone(model.developmentHand.value.choice)
					? [FocusPlacement({ selector: "#development-choice" })]
					: [],
			}
		},
		CancelledDevelopment: ({ id, expected }) => {
			if (
				!developmentContext(model, expected) ||
				Option.isNone(model.developmentHand) ||
				model.developmentHand.value.id !== id
			)
				return { model }

			return {
				model: {
					...model,
					developmentEpoch: model.developmentEpoch + 1,
					developmentHand: Option.some({
						id: model.developmentEpoch + 1,
						expected,
						choice: Option.none(),
					}),
				},
				commands: [
					FocusPlacement({
						selector: `#development-open-${Option.isSome(model.developmentHand.value.choice) ? model.developmentHand.value.choice.value.kind : "play-monopoly"}`,
					}),
				],
			}
		},
		SubmittedDevelopment: ({ draft }) => {
			if (
				!developmentContext(model, draft.expected) ||
				Option.isNone(model.developmentHand) ||
				!Schema.toEquivalence(DevelopmentHandUI)(model.developmentHand.value, draft) ||
				Option.isNone(draft.choice)
			)
				return { model }

			return turn(model, draft.choice.value)
		},
		OpenedTrade: ({ context }) => {
			if (!currentTradeContext(model, context)) return { model }

			return {
				model: {
					...model,
					tradeDraft: Option.some({ context, give: blankFields, receive: blankFields }),
				},
				commands: [FocusPlacement({ selector: "#trade-give-lumber" })],
			}
		},
		EditedTrade: ({ context, side, resource, value }) => {
			if (
				!currentTradeContext(model, context) ||
				Option.isNone(model.tradeDraft) ||
				!contextEqual(model.tradeDraft.value.context, context)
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
		SubmittedTrade: ({ draft }) => {
			if (
				Option.isNone(model.tradeDraft) ||
				!contextEqual(model.tradeDraft.value.context, draft.context) ||
				!currentTradeContext(model, draft.context)
			)
				return { model }

			const parsed = parseTrade(draft)

			return Result.match(parsed, {
				onFailure: () => error(model, "Enter whole card counts from 0 to 19 for every resource."),
				onSuccess: terms => turn(model, tradeAttempt({ draft, terms })),
			})
		},
		SelectedMaritime: ({ attempt }) => {
			if (Option.isSome(model.pendingBoard) || model.session.kind !== "playing") return { model }
			const projected = localView(model.session.game).turn

			const selected = Option.filter(
				attempt,
				attempt =>
					projected.kind === "actions" &&
					Array.some(projected.maritime, offered =>
						Schema.toEquivalence(MaritimeAttempt)(attempt, offered),
					),
			)

			return { model: { ...model, selectedMaritime: selected } }
		},
		EditedDiscard: ({ expected, resource, value }) => {
			if (Option.isSome(model.pendingBoard) || model.session.kind !== "playing") return { model }
			const turn = localView(model.session.game).turn

			if (turn.kind !== "discarding" || !tokensEqual(turn.expected, expected)) return { model }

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
		SubmittedDiscard: ({ draft }) => {
			const parsed = parseDiscard(draft.fields)

			return Result.match(parsed, {
				onFailure: () => error(model, "Enter a whole number for every resource."),
				onSuccess: cards => turn(model, { kind: "discard", expected: draft.expected, cards }),
			})
		},
		CompletedTheft: ({ request, cardIndex }) => {
			if (model.session.kind !== "playing" || Option.isSome(model.pendingBoard)) return { model }
			const result = resolveTheft({ game: model.session.game, request, cardIndex })

			return result.kind === "rejected"
				? { model }
				: accepted(
						model,
						{ kind: "playing", game: result.game },
						`Seat ${request.expected.seat} stole 1 resource from seat ${request.victim}.`,
					)
		},
		FailedTheft: ({ request }) => {
			if (model.session.kind !== "playing" || Option.isSome(model.pendingBoard)) return { model }
			const result = failTheft({ game: model.session.game, request })

			return result.kind === "rejected"
				? { model }
				: accepted(
						model,
						{ kind: "playing", game: result.game },
						"Resource draw failed. Retry the committed victim or restart.",
					)
		},
		ClickedRestart: () => ({ model: reset(model, current(model.session).seatCount) }),
		SelectedSeatCount: ({ seatCount }) => ({ model: reset(model, seatCount) }),
		ClickedNewBoard: () => {
			const state = current(model.session)

			if (state.generation === Number.MAX_SAFE_INTEGER)
				return error(model, "Session generation exhausted. Reload to restart.")

			const seed =
				(Option.match(model.pendingBoard, {
					onNone: () => state.board.seed,
					onSome: request => request.seed,
				}) +
					1) %
				0x100000000

			const next = reset(model, state.seatCount)
			const request = BoardRequest.make({ generation: current(next.session).generation, seed })

			return {
				model: { ...next, pendingBoard: Option.some(request) },
				commands: [GenerateBoard({ request })],
			}
		},
		CompletedGenerateBoard: ({ request, board }) =>
			!pendingMatches(model, request)
				? { model }
				: {
						model: {
							...model,
							pendingBoard: Option.none(),
							session: {
								kind: "placing",
								setup: createSetup({
									board,
									seatCount: current(model.session).seatCount,
									generation: request.generation,
								}),
							},
						},
					},
		FailedGenerateBoard: ({ request }) =>
			!pendingMatches(model, request)
				? { model }
				: error(
						{ ...model, pendingBoard: Option.none() },
						"Board generation failed. Try New board again.",
					),
		SelectedTarget: ({ attempt }) => ({ model: { ...model, selectedAttempt: attempt } }),
		SelectedBuildKind: ({ kind }) => ({
			model: { ...model, buildKind: kind, selectedAttempt: Option.none() },
		}),
		AttemptedPlacement: ({ attempt }) => {
			if (Option.isSome(model.pendingBoard))
				return error(model, "Board generation is pending. Wait or restart.")

			if (attempt.kind !== "setup") return turn(model, attempt.attempt)

			if (model.session.kind !== "placing")
				return error(model, "Initial placement has ended. Choose a current turn action.")
			const result = attemptPlacement({ setup: model.session.setup, attempt: attempt.attempt })

			if (result.kind === "rejected")
				return error(
					model,
					`Placement rejected: ${result.reason.kind}. Choose a current marked target.`,
				)

			if (projectSetup(result.setup).progress.kind === "complete") {
				// The completed setup check above excludes startGame's only rejection, incomplete-setup.
				const game = Result.getOrThrow(startGame({ setup: result.setup }))

				if (game.progress.kind !== "deck-pending")
					return error(model, "Could not prepare development deck.")

				const next = accepted(
					model,
					{ kind: "playing", game },
					"Initial placement complete. Preparing development deck.",
				)

				return {
					...next,
					commands: [...(next.commands ?? []), ShuffleDeck({ request: game.progress.request })],
				}
			}

			return accepted(
				model,
				{ kind: "placing", setup: result.setup },
				`Seat ${attempt.attempt.seat} placed ${attempt.attempt.placement.kind}.`,
			)
		},
		AttemptedTurn: ({ attempt }) => turn(model, attempt),
		CompletedDeck: ({ request, deck }) => {
			if (model.session.kind !== "playing" || Option.isSome(model.pendingBoard)) return { model }
			const result = resolveDevelopmentDeck({ game: model.session.game, request, deck })

			if (result.kind === "rejected") return { model }

			return accepted(
				model,
				{ kind: "playing", game: result.game },
				"Development deck prepared. Seat A rolls first.",
			)
		},
		FailedDeck: ({ request }) => {
			if (model.session.kind !== "playing" || Option.isSome(model.pendingBoard)) return { model }
			const result = failDevelopmentDeck({ game: model.session.game, request })

			if (result.kind === "rejected") return { model }

			return accepted(
				model,
				{ kind: "playing", game: result.game },
				"Development deck preparation failed. Retry or restart.",
			)
		},
		CompletedRoll: ({ request, dice }) => {
			if (model.session.kind !== "playing" || Option.isSome(model.pendingBoard)) return { model }
			const result = resolveRoll({ game: model.session.game, request, dice })

			if (result.kind === "rejected") return { model }

			return accepted(
				model,
				{ kind: "playing", game: result.game },
				`Seat ${request.expected.seat} rolled ${dice[0]} + ${dice[1]} = ${dice[0] + dice[1]}. ${dice[0] + dice[1] === 7 ? "No resources. Resolve discards and move the robber." : "Production applied to hands and bank."}`,
			)
		},
		FailedRoll: ({ request }) => {
			if (model.session.kind !== "playing" || Option.isSome(model.pendingBoard)) return { model }
			const result = failRoll({ game: model.session.game, request })

			return result.kind === "rejected"
				? { model }
				: error(
						{ ...model, session: { kind: "playing", game: result.game } },
						"Dice failed. Roll again to retry.",
					)
		},
		CompletedPlacementFocus: () => ({ model }),
		ToggledTopology: ({ isChecked }) => ({ model: { ...model, isTopologyVisible: isChecked } }),
		FailedBoardRendering: ({ message }) => ({
			model: { ...model, renderError: Option.some(message) },
		}),
		ClickedCreateRoom: () => ({ model }),
		CreatedRoom: () => ({ model }),
		FailedCreateRoom: () => ({ model }),
		ClickedJoin: () => ({ model }),
		ClaimedSeat: () => ({ model }),
		RefusedClaim: () => ({ model }),
		ClickedStart: () => ({ model }),
		ClickedRemove: () => ({ model }),
		ClickedReconnect: () => ({ model }),
		ClickedReloadRoom: () => ({ model }),
		ClickedCopyInvite: () => ({ model }),
		CopiedInvite: () => ({ model }),
		OpenedSocket: () => ({ model }),
		FailedSocket: () => ({ model }),
		ReleasedSocket: () => ({ model }),
		ReceivedFrame: () => ({ model }),
		ReceivedMalformedFrame: () => ({ model }),
		ClosedSocket: () => ({ model }),
		ElapsedReconnectDelay: () => ({ model }),
		SentFrame: () => ({ model }),
		FailedSend: () => ({ model }),
		TimedOutReply: () => ({ model }),
		HeldConnection: () => ({ model }),
		RequestedUrl: () => ({ model }),
		ChangedUrl: () => ({ model }),
		CompletedNavigation: () => ({ model }),
		FinishedBoardAnimation: ({ generation, id }) => ({
			model:
				generation !== current(model.session).generation
					? model
					: {
							...model,
							animationRequests: Array.filter(
								model.animationRequests,
								request => request.id !== id,
							),
						},
		}),
	})
