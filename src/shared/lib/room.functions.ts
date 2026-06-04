import { notFound, redirect } from "@tanstack/react-router"
import { createServerFn } from "@tanstack/react-start"
import * as S from "effect/Schema"
import { RoomIdSchema } from "@/shared/errors/lobby"
import { authMiddleware } from "@/shared/lib/auth-middleware"
import {
	createRoomAction,
	getRoomSnapshotAction,
	joinRoomAction,
	type RoomSnapshot,
} from "@/shared/lib/room-actions"

const JoinRoomSchema = S.Struct({
	roomId: RoomIdSchema,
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
		try {
			await joinRoomAction(context.session, data.roomId)
		} catch (error) {
			if (typeof error === "object" && error !== null && "_tag" in error) {
				switch (error._tag) {
					case "RoomNotFoundError":
						throw notFound()
					case "RoomFullError":
					case "RoomNotJoinableError":
					case "PlayerBannedFromRoomError":
						return "message" in error && typeof error.message === "string"
							? error.message
							: "Could not join room"
				}
			}
			throw error
		}

		if (data.redirect !== false) {
			throw redirect({ to: "/room/$roomId", params: { roomId: data.roomId } })
		}

		return undefined
	})

const RoomIdOnlySchema = S.Struct({
	roomId: RoomIdSchema,
})

/** Loads public/private room state over HTTP (before the room WebSocket syncs). */
export const getRoomSnapshotFn = createServerFn({ method: "POST" })
	.middleware([authMiddleware])
	.inputValidator(S.toStandardSchemaV1(RoomIdOnlySchema))
	.handler(async ({ context, data }): Promise<RoomSnapshot> => {
		try {
			return await getRoomSnapshotAction(context.session, data.roomId)
		} catch (error) {
			if (typeof error === "object" && error !== null && "_tag" in error) {
				if (error._tag === "RoomNotFoundError") {
					throw notFound()
				}
			}
			throw error
		}
	})
