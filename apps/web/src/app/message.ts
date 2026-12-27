import { SeatId, TurnAttempt } from "@settle/game-engine"
import { MessageId, RoomCode, ServerMessage } from "@settle/protocol"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { BoardAttempt } from "./table/board-attempt"

export const BuildKind = Schema.Literals(["road", "settlement", "city"])

export type BuildKind = typeof BuildKind.Type

export const Message = UiSchema.TaggedEnum({
	ClickedPiece: { kind: BuildKind },
	/** The first tap on a place nothing marks. The second one builds. */
	TappedPlace: { id: Schema.String },
	TappedAside: {},
	PressedEscape: {},
	ToggledHistory: { open: Schema.Boolean },
	ToggledScore: { open: Schema.Boolean },
	AttemptedPlacement: { attempt: BoardAttempt },
	AttemptedTurn: { attempt: TurnAttempt },
	ClickedCreateRoom: {},
	CreatedRoom: { code: RoomCode },
	FailedCreateRoom: { reason: Schema.String },
	ClickedJoin: {},
	ClaimedSeat: { seat: SeatId },
	RefusedClaim: { reason: Schema.String },
	ProbedSeat: { seat: SeatId },
	RefusedProbe: { reason: Schema.String },
	ClickedStart: {},
	ClickedRemove: { seat: SeatId },
	ClickedAddBot: {},
	ClickedReconnect: {},
	ClickedReloadRoom: {},
	ClickedCopyInvite: {},
	ClickedToggleMute: {},
	/** Signing in or out went wrong, and why. */
	FailedAccount: { text: Schema.String },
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
	/** A card reached the end of its flight. */
	LandedCard: { id: Schema.String, flown: Schema.Boolean },
	HeldConnection: { epoch: Schema.Int },
})

export type Message = typeof Message.Type
