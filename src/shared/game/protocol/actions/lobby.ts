import * as S from "effect/Schema"
import { UserIdSchema } from "@/shared/errors/lobby"
import { PartialRoomSettingsSchema } from "@/shared/game/protocol/state/settings"

export const LobbyActionSchemas = [
	S.Struct({ type: S.Literal("toggle_ready") }),
	S.Struct({ type: S.Literal("set_visibility"), public: S.Boolean }),
	S.Struct({ type: S.Literal("update_settings"), settings: PartialRoomSettingsSchema }),
	S.Struct({ type: S.Literal("kick_player"), playerId: UserIdSchema }),
	S.Struct({ type: S.Literal("add_bot") }),
	S.Struct({ type: S.Literal("remove_bot"), playerId: UserIdSchema }),
	S.Struct({ type: S.Literal("start_game") }),
	S.Struct({ type: S.Literal("return_to_lobby") }),
] as const
