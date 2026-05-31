import { notFound, redirect } from "@tanstack/react-router"
import { createServerFn } from "@tanstack/react-start"
import * as S from "effect/Schema"
import { RoomId } from "@/errors/lobby"
import { authMiddleware } from "@/lib/auth-middleware"
import { createRoomAction, joinRoomAction } from "@/lib/room-actions"

const JoinRoomSchema = S.Struct({
	roomId: RoomId,
	redirect: S.Boolean.pipe(S.optionalKey),
})

/** Create room fn. */
export const createRoomFn = createServerFn({ method: "POST" })
	.middleware([authMiddleware])
	.handler(async ({ context }) => createRoomAction(context.session))

/** Join room fn. */
export const joinRoomFn = createServerFn({ method: "POST" })
	.middleware([authMiddleware])
	.inputValidator(S.toStandardSchemaV1(JoinRoomSchema))
	.handler(async ({ context, data }): Promise<string | undefined> => {
		const result = await joinRoomAction(context.session, data.roomId)
		if (Result.isError(result)) {
			switch (result.error._tag) {
				case "ResultDeserializationError":
					throw new Error("joinRoom received an undeserializible value.", { cause: result.error })
				case "RoomNotFoundError":
					throw notFound()
				case "RoomFullError":
				case "RoomNotJoinableError":
				case "PlayerBannedFromRoomError":
					return result.error.message
			}
		}

		if (data.redirect !== false) {
			throw redirect({ to: "/room/$roomId", params: { roomId: data.roomId } })
		}

		return undefined
	})
