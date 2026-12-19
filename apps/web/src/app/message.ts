import {
	CardVector,
	type PlayDevelopmentAttempt,
	type TradeTerms,
	SeatId,
	TurnAttempt,
} from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { MessageId, RoomCode, ServerMessage } from "@settle/protocol"
import { Array, Record, Schema, String as Str } from "effect"
import { UiSchema } from "effect/ui"
import { BoardAnimationFinished, BoardAttempt } from "../canvas/board-renderer"

/** Card counts as typed, one field per resource. */
export const CardFields = Schema.Record(Resource, Schema.String)

export type CardFields = typeof CardFields.Type

export const blankCards: CardFields = { brick: "0", lumber: "0", wool: "0", grain: "0", ore: "0" }

/** The whole card counts the fields hold, or why they hold none. */
export const parseCards = (fields: CardFields) =>
	Schema.decodeUnknownResult(CardVector)(
		Record.fromEntries(
			Array.map(Resource.literals, resource => [
				resource,
				/^(0|[1-9][0-9]*)$/.test(fields[resource]) ? Number(fields[resource]) : NaN,
			]),
		),
	)

/** A card play as its picker names it: the resources it takes, or the card itself. */
export const cardLabel = (attempt: PlayDevelopmentAttempt) =>
	attempt.kind === "play-monopoly"
		? attempt.resource
		: attempt.kind === "play-year-of-plenty"
			? Array.join(
					Array.map(
						Array.filter(Resource.literals, resource => attempt.cards[resource] > 0),
						resource => `${attempt.cards[resource]} ${resource}`,
					),
					", ",
				)
			: Str.slice(5)(attempt.kind)

export const BuildKind = Schema.Literals(["road", "settlement", "city"])

export type BuildKind = typeof BuildKind.Type

export const Message = UiSchema.TaggedEnum({
	SelectedTarget: { attempt: Schema.Option(BoardAttempt) },
	SelectedBuildKind: { kind: BuildKind },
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
	RefusedClaim: { reason: Schema.String },
	ElapsedClaimDelay: {},
	ProbedSeat: { seat: SeatId },
	RefusedProbe: { reason: Schema.String },
	ClickedStart: {},
	ClickedRemove: { seat: SeatId },
	ClickedAddBot: {},
	ClickedReconnect: {},
	ClickedReloadRoom: {},
	ClickedCopyInvite: {},
	CopiedInvite: { copied: Schema.Boolean },
	OpenedSocket: { epoch: Schema.Int },
	FailedSocket: { epoch: Schema.Int },
	ReceivedFrame: { epoch: Schema.Int, message: ServerMessage },
	ReceivedMalformedFrame: { epoch: Schema.Int },
	ClosedSocket: { epoch: Schema.Int, code: Schema.Int, reason: Schema.String },
	ElapsedReconnectDelay: { epoch: Schema.Int },
	SentFrame: { id: MessageId },
	FailedSend: { id: MessageId, reason: Schema.Literals(["not-connected", "encode"]) },
	TimedOutReply: { id: MessageId },
	HeldConnection: { epoch: Schema.Int },
})

export type Message = typeof Message.Type

export const formatTerms = (terms: TradeTerms) =>
	`give ${formatCards(terms.give)}; request ${formatCards(terms.receive)}`

/** Cards as a list, such as `2 wool, 1 ore`. */
export const formatCards = (cards: CardVector) =>
	Array.join(
		Array.map(
			Array.filter(Resource.literals, resource => cards[resource] > 0),
			resource => `${cards[resource]} ${resource}`,
		),
		", ",
	)
