import type { Types } from "effect"
import * as S from "effect/Schema"
import { UserIdSchema } from "@/shared/types/ids"

/** One seated player in lobby or in-game player list broadcasts. */
export const LobbyPlayerSchema = S.Struct({
	userId: UserIdSchema,
	displayName: S.String,
	isHost: S.Boolean,
	ready: S.Boolean,
	color: S.String,
	isBot: S.Boolean.pipe(S.optionalKey),
	image: S.NullOr(S.String).pipe(S.optionalKey),
})

export type LobbyPlayer = Types.DeepMutable<typeof LobbyPlayerSchema.Type>
