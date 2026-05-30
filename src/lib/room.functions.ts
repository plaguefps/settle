import { notFound, redirect } from "@tanstack/react-router"
import { createServerFn } from "@tanstack/react-start"
import { Result } from "better-result"
import { z } from "zod"
import { authMiddleware } from "@/lib/auth-middleware"
import { createRoomAction, joinRoomAction } from "@/lib/room-actions"

const joinRoomInputSchema = z.object({
	roomId: z.string(),
	/** When false, join without navigating (e.g. room page refresh). Defaults to true. */
	redirect: z.boolean().optional(),
})

/** Create room fn. */
export const createRoomFn = createServerFn({ method: "POST" })
	.middleware([authMiddleware])
	.handler(async ({ context }) => createRoomAction(context.session))

/** Join room fn. */
export const joinRoomFn = createServerFn({ method: "POST" })
	.middleware([authMiddleware])
	.inputValidator(joinRoomInputSchema)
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
