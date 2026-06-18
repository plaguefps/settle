import * as S from "effect/Schema"
import { PartialResourceHandSchema } from "@/shared/errors/game"
import { TradeOfferIdSchema, UserIdSchema } from "@/shared/types/ids"

/** Validates trade offers on the wire and in persisted game snapshots. */
export const TradeOfferSchema = S.Struct({
	id: TradeOfferIdSchema.annotate({
		description: "Stable id used in accept, reject, confirm, and cancel actions.",
	}),
	fromId: UserIdSchema.annotate({ description: "Player who created this offer." }),
	toId: S.NullOr(UserIdSchema).annotate({
		description:
			"When set, only this player may accept (targeted offers and counter-offers). When null, any other seated player may respond.",
	}),
	offer: PartialResourceHandSchema.annotate({
		description: "Resources the offerer gives (ignored when offerAny is true).",
	}),
	request: PartialResourceHandSchema.annotate({
		description: "Resources the offerer wants in return (ignored when requestAny is true).",
	}),
	offerAny: S.Boolean.annotate({
		description: "Offerer will give some resources of their choice at confirm time.",
	}),
	requestAny: S.Boolean.annotate({
		description: "Offerer will accept some resources of their choice at confirm time.",
	}),
	createdAt: S.Int.annotate({ description: "Unix ms when the offer was created." }),
	expiresAt: S.Int.annotate({ description: "Unix ms when the offer expires if not completed." }),
	declinedBy: S.Array(UserIdSchema).annotate({
		description: "User ids who declined; removed once every respondent has declined.",
	}),
	acceptorGiveByPlayerId: S.Record(UserIdSchema, PartialResourceHandSchema).annotate({
		description:
			"Resources each acceptor will pay when the trade completes. Keys are acceptor user ids.",
	}),
	acceptedPlayerIds: S.Array(UserIdSchema).annotate({
		description: "Accept order (first entry is first-come-first-served for confirm_trade).",
	}),
	parentOfferId: S.optionalKey(TradeOfferIdSchema).annotate({
		description: "When set, this offer is a counter to the parent open offer.",
	}),
})

/** A player-to-player trade proposal (or counter-offer) awaiting responses. */
export type TradeOffer = typeof TradeOfferSchema.Type
