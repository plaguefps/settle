export * from "./auth"
export * from "./game"
export * from "./lobby"
export * from "./room"
export * from "./serialize"

import type { AuthError } from "./auth"
import type { GameError } from "./game"
import type { LobbyError } from "./lobby"
import type { RoomError } from "./room"

export type AppError = AuthError | LobbyError | RoomError | GameError
