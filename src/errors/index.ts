export * from "./auth"
export * from "./game"
export * from "./lobby"
export * from "./room"
export * from "./validation"

import type { AuthError } from "./auth"
import type { GameError } from "./game"
import type { LobbyError } from "./lobby"
import type { RoomError } from "./room"
import type { ValidationErrorType } from "./validation"

/** All tagged errors surfaced to clients and WebSocket handlers. */
export type AppError = AuthError | LobbyError | RoomError | GameError | ValidationErrorType
