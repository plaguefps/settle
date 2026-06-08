import * as S from "effect/Schema"
import { PartialResourceHandSchema } from "@/shared/errors/game"
import { UserIdSchema } from "@/shared/errors/lobby"
import { DevCardSchema, PieceSchema, ResourceSchema } from "@/shared/game/types"

const ResourceGainSourceSchema = S.Literals(["dice", "setup", "year_of_plenty"])
const StealSourceSchema = S.Literals(["robber", "monopoly"])

/** Redactable action-log events streamed to clients. */
export const GameLogEntrySchema = S.Union([
	S.Struct({ kind: S.Literal("turn_separator") }),
	S.Struct({
		kind: S.Literal("built"),
		userId: UserIdSchema,
		piece: PieceSchema,
	}),
	S.Struct({
		kind: S.Literal("rolled"),
		userId: UserIdSchema,
		dice: S.Tuple([S.Int, S.Int]),
	}),
	S.Struct({
		kind: S.Literal("got_resources"),
		userId: UserIdSchema,
		resources: PartialResourceHandSchema,
		source: S.optionalKey(ResourceGainSourceSchema),
	}),
	/** Animation-only: per-hex dice production (hidden from Game Log UI). */
	S.Struct({
		kind: S.Literal("hex_produced"),
		hexId: S.Int,
		grants: S.Array(
			S.Struct({
				userId: UserIdSchema,
				resource: ResourceSchema,
				amount: S.Int,
			}),
		),
	}),
	S.Struct({ kind: S.Literal("insufficient_stock") }),
	S.Struct({
		kind: S.Literal("robber_blocked_production"),
		hexId: S.Int,
	}),
	S.Struct({
		kind: S.Literal("discarded"),
		userId: UserIdSchema,
		resources: PartialResourceHandSchema,
	}),
	S.Struct({
		kind: S.Literal("moved_robber"),
		userId: UserIdSchema,
		hexId: S.Int,
		stealFrom: S.optionalKey(UserIdSchema),
	}),
	S.Struct({
		kind: S.Literal("stole"),
		source: StealSourceSchema,
		thiefId: UserIdSchema,
		victimId: S.optionalKey(UserIdSchema),
		resource: S.optionalKey(ResourceSchema),
		amount: S.optionalKey(S.Int),
	}),
	S.Struct({
		kind: S.Literal("bought_dev_card"),
		userId: UserIdSchema,
	}),
	S.Struct({
		kind: S.Literal("activated_dev_card"),
		userId: UserIdSchema,
		cardType: DevCardSchema,
	}),
	S.Struct({
		kind: S.Literal("bank_traded"),
		userId: UserIdSchema,
		gave: PartialResourceHandSchema,
		took: PartialResourceHandSchema,
	}),
	S.Struct({
		kind: S.Literal("offered_trade"),
		userId: UserIdSchema,
		offer: PartialResourceHandSchema,
		request: PartialResourceHandSchema,
		offerAny: S.Boolean,
		requestAny: S.Boolean,
	}),
	S.Struct({
		kind: S.Literal("accepted_trade"),
		fromUserId: UserIdSchema,
		toUserId: UserIdSchema,
		gave: PartialResourceHandSchema,
		took: PartialResourceHandSchema,
		offerAny: S.Boolean,
		requestAny: S.Boolean,
	}),
	S.Struct({
		kind: S.Literal("player_disconnected"),
		userId: UserIdSchema,
	}),
	S.Struct({
		kind: S.Literal("player_reconnected"),
		userId: UserIdSchema,
	}),
])
export type GameLogEntry = typeof GameLogEntrySchema.Type
