import * as S from "effect/Schema"
import { PlayerPrivateStateSchema } from "@/shared/game/protocol/state/game"

export const decodePlayerPrivateState = S.decodeUnknownOption(PlayerPrivateStateSchema)
