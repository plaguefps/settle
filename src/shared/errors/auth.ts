import * as S from "effect/Schema"

export class NotAuthenticatedError extends S.TaggedError<NotAuthenticatedError>()(
	"NotAuthenticatedError",
	{
		cause: S.optional(S.Unknown),
	},
) {
	override get message() {
		return "You must be authenticated to perform this action"
	}
}

export class ForbiddenError extends S.TaggedError<ForbiddenError>()("ForbiddenError", {
	cause: S.optional(S.Unknown),
}) {
	override get message() {
		return "You are not allowed to perform this action"
	}
}
