import {
	PlayDevelopmentAttempt,
	CardVector,
	TradeTerms,
	SeatId,
	MaritimeAttempt,
	TurnToken,
	TurnAttempt,
} from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { MessageId, RoomCode, ServerMessage } from "@settle/protocol"
import { Array, Option, Record, Result, Schema } from "effect"
import { Url } from "foldkit"
import { defineMessageUnion } from "foldkit/message"
import { UrlRequest } from "foldkit/navigation"
import { BoardAnimationFinished, BoardAttempt } from "./board-renderer"

/** Card counts as the player typed them, one field per resource. */
export const DraftFields = Schema.Record(Resource, Schema.String)

export type DraftFields = typeof DraftFields.Type

/**
 * What a trade draft is for: an offer to seat `to`, or a counter to `to`'s
 * offer. It names no turn token; the submit captures one from the view on screen.
 */
export const TradeTarget = Schema.Struct({
	kind: Schema.Literals(["proposal", "counter"]),
	to: SeatId,
})

export type TradeTarget = typeof TradeTarget.Type

export const TradeDraft = Schema.Struct({
	...TradeTarget.fields,
	give: DraftFields,
	receive: DraftFields,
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
	expected,
	terms,
}: {
	readonly draft: TradeDraft
	readonly expected: TurnToken
	readonly terms: TradeTerms
}): TurnAttempt =>
	draft.kind === "proposal"
		? { kind: "propose-trade", expected, to: draft.to, terms }
		: { kind: "counter-trade", expected, terms }

export const parseDiscard = (fields: DraftFields) =>
	Schema.decodeUnknownResult(CardVector)(
		Record.fromEntries(
			Array.map(Resource.literals, resource => [
				resource,
				/^(0|[1-9][0-9]*)$/.test(fields[resource]) ? Number(fields[resource]) : NaN,
			]),
		),
	)

/** A resource card play as chosen, without the turn token its attempt carries. */
export const DevelopmentChoice = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("play-monopoly"), resource: Resource }),
	Schema.Struct({ kind: Schema.Literal("play-year-of-plenty"), cards: CardVector }),
])

export type DevelopmentChoice = typeof DevelopmentChoice.Type

export const choiceOf = (attempt: PlayDevelopmentAttempt): Option.Option<DevelopmentChoice> =>
	attempt.kind === "play-monopoly"
		? Option.some({ kind: attempt.kind, resource: attempt.resource })
		: attempt.kind === "play-year-of-plenty"
			? Option.some({ kind: attempt.kind, cards: attempt.cards })
			: Option.none()

const choiceEqual = Schema.toEquivalence(DevelopmentChoice)

/** The offered play `choice` names, carrying the turn token of the view that offered it. */
export const chosenPlay = ({
	plays,
	choice,
}: {
	readonly plays: ReadonlyArray<PlayDevelopmentAttempt>
	readonly choice: DevelopmentChoice
}) =>
	Array.findFirst(plays, play =>
		Option.exists(choiceOf(play), offered => choiceEqual(offered, choice)),
	)

export const DevelopmentHandUI = Schema.Struct({
	id: Schema.Int,
	choice: Schema.Option(DevelopmentChoice),
})

export type DevelopmentHandUI = typeof DevelopmentHandUI.Type

export const BuildKind = Schema.Literals(["road", "settlement", "city"])

export type BuildKind = typeof BuildKind.Type

export const Message = defineMessageUnion({
	RevealedDevelopment: {},
	ConcealedDevelopment: {},
	ChoseDevelopment: { id: Schema.Int, choice: Schema.Option(DevelopmentChoice) },
	CancelledDevelopment: { id: Schema.Int },
	SubmittedDevelopment: { id: Schema.Int, attempt: PlayDevelopmentAttempt },
	OpenedTrade: { target: TradeTarget },
	EditedTrade: {
		target: TradeTarget,
		side: Schema.Literals(["give", "receive"]),
		resource: Resource,
		value: Schema.String,
	},
	SubmittedTrade: { target: TradeTarget, expected: TurnToken },
	SelectedMaritime: { attempt: Schema.Option(MaritimeAttempt) },
	EditedDiscard: { resource: Resource, value: Schema.String },
	SubmittedDiscard: { expected: TurnToken },
	SelectedTarget: { attempt: Schema.Option(BoardAttempt) },
	SelectedBuildKind: { kind: BuildKind },
	CompletedPlacementFocus: {},
	AttemptedPlacement: { attempt: BoardAttempt },
	AttemptedTurn: { attempt: TurnAttempt },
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
