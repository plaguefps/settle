import { SeatId, TurnAttempt } from "@settle/game-engine"
import { MessageId, RoomCode, RoomSettings, ServerMessage } from "@settle/protocol"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Volume } from "../audio/settings"
import { ScaleChoice, ScaleStep } from "../display/settings"
import { CornerControl } from "./corner"
import { BoardAttempt } from "./table/board-attempt"

export const BuildKind = Schema.Literals(["road", "settlement", "city"])

export type BuildKind = typeof BuildKind.Type

/** The settings a slider sets, and those a switch does. */
export const SliderSetting = Schema.Literals(["pointsToWin", "turnSeconds", "cardLimit"])

export type SliderSetting = typeof SliderSetting.Type

export const SwitchSetting = Schema.Literals(["friendlyRobber", "bankHidden"])

export type SwitchSetting = typeof SwitchSetting.Type

export const Message = UiSchema.TaggedEnum({
	ClickedPiece: { kind: BuildKind },
	/** The first tap on a place nothing marks. The second one builds. */
	TappedPlace: { id: Schema.String },
	TappedAside: {},
	PressedEscape: {},
	ToggledGameLog: { open: Schema.Boolean },
	/** A pinned log stays open until its own tile closes it. */
	PinnedGameLog: { pinned: Schema.Boolean },
	/** The window became as narrow as a phone, or wider than one. */
	ResizedWindow: { phone: Schema.Boolean },
	/** The keyboard came to the log's lines, or left them. */
	FocusedGameLog: { focused: Schema.Boolean },
	ToggledScore: { open: Schema.Boolean },
	AttemptedPlacement: { attempt: BoardAttempt },
	AttemptedTurn: { attempt: TurnAttempt },
	/** This player stops the offers of these seats from reaching them, or lets them through again. */
	BlockedTrades: { seats: Schema.Array(SeatId), blocked: Schema.Boolean },
	/** A guest changes their name, in the lobby. */
	ToggledRename: { open: Schema.Boolean },
	TypedRename: { text: Schema.String },
	SubmittedRename: {},
	ClickedCreateRoom: {},
	CreatedRoom: { code: RoomCode },
	FailedCreateRoom: { reason: Schema.String },
	ClickedJoin: {},
	ClaimedSeat: { seat: SeatId },
	RefusedClaim: { reason: Schema.String },
	ProbedSeat: { seat: SeatId },
	RefusedProbe: { reason: Schema.String },
	/** The host plays again, or a player retries the way to the room the host opened. */
	ClickedPlayAgain: {},
	EnteredNextRoom: { code: RoomCode, seat: SeatId },
	RefusedNextRoom: { reason: Schema.String },
	ClickedStart: {},
	ClickedRemove: { seat: SeatId },
	ClickedAddBot: {},
	/** The host is still dragging a slider, so the room does not hear of it yet. */
	MovedSlider: { setting: SliderSetting, value: Schema.Int },
	ReleasedSlider: { setting: SliderSetting, value: Schema.Int },
	/** The browser took the touch from the slider, to scroll the page. */
	CancelledSlider: { setting: SliderSetting },
	/** The slider let go of that touch, and reports nothing more of it. */
	SettledSlider: { setting: SliderSetting },
	ToggledSetting: { setting: SwitchSetting, on: Schema.Boolean },
	ChoseSettings: { settings: RoomSettings },
	ClickedReconnect: {},
	ClickedReloadRoom: {},
	ClickedCopyInvite: {},
	ToggledSound: { open: Schema.Boolean },
	/** A pointer rests on one of the corner's controls, or the keyboard is on it. */
	ShowedTip: { control: CornerControl },
	HidTip: { control: CornerControl },
	/** An arrow key, from anywhere in a room. */
	PressedLouder: {},
	PressedQuieter: {},
	MovedVolume: { volume: Volume },
	/** The slider was let go, so its volume is heard once. */
	ReleasedVolume: {},
	ToggledMute: { muted: Schema.Boolean },
	ToggledScale: { open: Schema.Boolean },
	ChoseScale: { choice: ScaleChoice },
	/** The window came to have room for the interface at this step, or no longer has. */
	FittedScale: { step: ScaleStep, fits: Schema.Boolean },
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
