import { Effect, Option } from "effect"
import * as S from "effect/Schema"
import { GameStateSchema, type GameState } from "@/shared/game/protocol/state/game"

const toMutableGameState = (state: typeof GameStateSchema.Type): GameState => state as GameState

export const decodeGameState = (input: unknown): Effect.Effect<GameState, S.SchemaError> =>
	S.decodeUnknownEffect(GameStateSchema)(input).pipe(Effect.map(toMutableGameState))

export const decodeStoredGameState = (raw: unknown): Effect.Effect<GameState | null> =>
	raw == null
		? Effect.succeed(null)
		: decodeGameState(raw).pipe(Effect.option, Effect.map(Option.getOrNull))

export const decodeKnownGameState = (state: GameState): Effect.Effect<GameState, S.SchemaError> =>
	S.decodeEffect(GameStateSchema)(state).pipe(Effect.map(toMutableGameState))
