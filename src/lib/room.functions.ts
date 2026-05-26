import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { authMiddleware } from "@/lib/auth-middleware"
import { createRoomAction, getRoomSnapshotAction, joinRoomAction } from "@/lib/room-actions"
import { Result } from "better-result"

const roomIdSchema = z.object({ roomId: z.string() })

export const createRoomFn = createServerFn({ method: "POST" })
	.middleware([authMiddleware])
	.handler(async ({ context }) => createRoomAction(context.session))

export const joinRoomFn = createServerFn({ method: "POST" })
	.middleware([authMiddleware])
	.inputValidator(roomIdSchema)
	.handler(async ({ context, data }) => {
		const result = await joinRoomAction(context.session, data.roomId)
		if (Result.isError(result)) {
			switch(result.error._tag) {
				case "ResultDeserializationError":
					throw new Error("joinRoom received an undeserializible value.", { cause: result.error })
					break
				case "RoomNotFoundError":
					throw notFound()
					break
				case "RoomFullError":
					return result.error.message
			}
		}

		throw redirect({ to: "/rooms/$roomId", params: { roomId: result.value }})
	})

export const getRoomSnapshotFn = createServerFn({ method: "GET" })
	.inputValidator(roomIdSchema)
	.handler(async ({ data }) => {
		const result = await getRoomSnapshotAction(data.roomId)
		if (Result.isError(result)) {
			switch(result.error._tag) {
				case "ResultDeserializationError":
					throw new Error("getRoomSnapshot received an undeserializible value.", { cause: result.error })
					break
				case "RoomNotFoundError":
					throw notFound()
					break
			}
		}

		return result.value
	})
