import * as S from "effect/Schema"

/** How a claim interacts with an existing active-room membership. */
export const ClaimModeSchema = S.Literals(["exclusive", "override"])

/** Inferred {@link ClaimModeSchema}. */
export type ClaimMode = typeof ClaimModeSchema.Type
