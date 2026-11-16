import {
	PlayDevelopmentAttempt,
	CardVector,
	TradeTerms,
	ProposalContext,
	SeatId,
	MaritimeAttempt,
	TurnToken,
	TheftRequest,
	TheftIndex,
	SeatCount,
	SetupGeneration,
	TurnAttempt,
	Dice,
	RollRequest,
	DeckRequest,
	DevelopmentDeck,
} from "@settle/game-engine"
import { Resource, Board, Seed } from "@settle/game-model"
import { MessageId, RoomCode, ServerMessage } from "@settle/protocol"
import { Array, Record, Result, Schema } from "effect"
import { Url } from "foldkit"
import { defineMessageUnion } from "foldkit/message"
import { UrlRequest } from "foldkit/navigation"
import { BoardAnimationFinished, BoardAttempt } from "./board-renderer"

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

export const BuildKind = Schema.Literals(["road", "settlement", "city"])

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
	SelectedBuildKind: { kind: BuildKind },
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
