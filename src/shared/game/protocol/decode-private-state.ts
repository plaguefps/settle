import * as S from "effect/Schema"
import { PlayerPrivateStateSchema } from "@/shared/game/protocol/state/game"

/** Validates a private overlay envelope payload from the game room agent. */
export const decodePlayerPrivateState = S.decodeUnknownOption(PlayerPrivateStateSchema)
