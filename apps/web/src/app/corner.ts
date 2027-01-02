import { Schema } from "effect"

/** The room's own controls, in the corner. */
export const CornerControl = Schema.Literals(["game-log", "sound", "scale", "leave"])

export type CornerControl = typeof CornerControl.Type
