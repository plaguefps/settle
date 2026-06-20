import * as S from "effect/Schema"
import { PartialResourceHandSchema } from "@/shared/errors/game"
import { UserIdSchema, TradeOfferIdSchema } from "@/shared/types/ids"

export const TradingActionSchemas = [
	S.Struct({
		type: S.Literal("bank_trade"),
		give: PartialResourceHandSchema,
		receive: PartialResourceHandSchema,
	}),
	S.Struct({
		type: S.Literal("offer_trade"),
		offer: PartialResourceHandSchema,
		request: PartialResourceHandSchema,
		offerAny: S.optionalKey(S.Boolean),
		requestAny: S.optionalKey(S.Boolean),
		targetId: S.optionalKey(UserIdSchema),
	}),
	S.Struct({
		type: S.Literal("counter_trade"),
		parentOfferId: TradeOfferIdSchema,
		offer: PartialResourceHandSchema,
		request: PartialResourceHandSchema,
		offerAny: S.optionalKey(S.Boolean),
		requestAny: S.optionalKey(S.Boolean),
	}),
	S.Struct({
		type: S.Literal("accept_trade"),
		offerId: TradeOfferIdSchema,
		give: S.optionalKey(PartialResourceHandSchema),
	}),
	S.Struct({
		type: S.Literal("confirm_trade"),
		offerId: TradeOfferIdSchema,
		withPlayerId: UserIdSchema,
		take: S.optionalKey(PartialResourceHandSchema),
	}),
	S.Struct({ type: S.Literal("reject_trade"), offerId: TradeOfferIdSchema }),
	S.Struct({ type: S.Literal("cancel_trade"), offerId: TradeOfferIdSchema }),
] as const
