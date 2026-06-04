import { Effect, Exit } from "effect"
import * as S from "effect/Schema"
import { InvalidActionError } from "@/shared/errors/game"
import { BuildingActionSchemas } from "@/shared/game/protocol/actions/building"
import { ConnectionActionSchemas } from "@/shared/game/protocol/actions/connection"
import { DevCardActionSchemas } from "@/shared/game/protocol/actions/dev-cards"
import { LobbyActionSchemas } from "@/shared/game/protocol/actions/lobby"
import { RobberActionSchemas } from "@/shared/game/protocol/actions/robber"
import { SetupActionSchemas } from "@/shared/game/protocol/actions/setup"
import { TradingActionSchemas } from "@/shared/game/protocol/actions/trading"
import { TurnActionSchemas } from "@/shared/game/protocol/actions/turn"
import { RoomSettingsSchema } from "@/shared/game/protocol/state/settings"
import { GamePhaseSchema } from "@/shared/game/types"

/** All client-to-server game actions (discriminated on `type`). */
export const GameActionSchema = S.Union([
	...LobbyActionSchemas,
	...SetupActionSchemas,
	...TurnActionSchemas,
	...BuildingActionSchemas,
	...DevCardActionSchemas,
	...RobberActionSchemas,
	...TradingActionSchemas,
	...ConnectionActionSchemas,
])

/** Parsed {@link GameActionSchema}. */
export type GameAction = typeof GameActionSchema.Type

/** Validates a client action name and payload against {@link GameActionSchema}. */
export const decodeGameAction = S.decodeUnknownExit(GameActionSchema)

/** Validates room settings. */
export const decodeRoomSettings = S.decodeUnknownExit(RoomSettingsSchema)

/** Validates a client action name and payload for the current game phase. */
export function parseGameAction(
	name: string,
	payload: unknown,
	phase: (typeof GamePhaseSchema)["Type"],
): Effect.Effect<GameAction, InvalidActionError> {
	return Effect.gen(function* () {
		const body =
			typeof payload === "object" && payload !== null ? { type: name, ...payload } : { type: name }
		const exit = decodeGameAction(body)
		if (Exit.isSuccess(exit)) return exit.value
		return yield* new InvalidActionError({
			action: name,
			phase,
			reason: "Invalid payload",
		})
	})
}
