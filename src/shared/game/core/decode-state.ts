import { Effect, Option } from "effect"
import * as S from "effect/Schema"
import { GameStateSchema, type GameState } from "@/shared/game/protocol/state/game"

const toMutableGameState = (state: typeof GameStateSchema.Type): GameState => state as GameState

/** Decodes persisted storage into {@link GameState}. */
export const decodeGameState = (input: unknown): Effect.Effect<GameState, S.SchemaError> =>
	S.decodeUnknownEffect(GameStateSchema)(input).pipe(Effect.map(toMutableGameState))

/** Decodes optional persisted room state; missing or invalid blobs become `null`. */
export const decodeStoredGameState = (raw: unknown): Effect.Effect<GameState | null> =>
	raw == null
		? Effect.succeed(null)
		: decodeGameState(raw).pipe(Effect.option, Effect.map(Option.getOrNull))

/** Re-validates in-memory state after domain transitions. */
export const decodeKnownGameState = (state: GameState): Effect.Effect<GameState, S.SchemaError> =>
	S.decodeEffect(GameStateSchema)(state).pipe(Effect.map(toMutableGameState))
