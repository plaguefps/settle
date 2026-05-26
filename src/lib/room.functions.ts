import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { authMiddleware } from "@/lib/auth-middleware"
import { createRoomAction, getRoomSnapshotAction, joinRoomAction } from "@/lib/room-actions"

const roomIdSchema = z.object({ roomId: z.string() })

export const createRoomFn = createServerFn({ method: "POST", strict: false })
	.middleware([authMiddleware])
	.handler(async ({ context }) => createRoomAction(context.session))

export const joinRoomFn = createServerFn({ method: "POST", strict: false })
	.middleware([authMiddleware])
	.inputValidator(roomIdSchema)
	.handler(async ({ context, data }) => joinRoomAction(context.session, data.roomId))

export const getRoomSnapshotFn = createServerFn({ method: "GET", strict: false })
	.inputValidator(roomIdSchema)
	.handler(async ({ data }) => getRoomSnapshotAction(data.roomId))
