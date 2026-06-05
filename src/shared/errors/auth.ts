import * as S from "effect/Schema"

/** Request lacks a valid authenticated session. */
export class NotAuthenticatedError extends S.TaggedErrorClass<NotAuthenticatedError>()(
	"NotAuthenticatedError",
	{
		cause: S.optional(S.Unknown),
	},
) {
	override get message() {
		return "You must be authenticated to perform this action"
	}
}

/** Authenticated user is not allowed to perform this action. */
export class ForbiddenError extends S.TaggedErrorClass<ForbiddenError>()("ForbiddenError", {
	cause: S.optional(S.Unknown),
}) {
	override get message() {
		return "You are not allowed to perform this action"
	}
}
