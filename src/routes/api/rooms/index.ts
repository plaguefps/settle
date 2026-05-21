import { createFileRoute } from "@tanstack/react-router"
import { serializeErr } from "@/errors/serialize"
import { createRoomApiBodySchema } from "@/game/protocol/messages"
import { createRoomAction, listPublicRoomsAction } from "@/lib/room-actions"
import { parseRequestBody } from "@/lib/parse-request-body"
import { Result } from "better-result"

export const Route = createFileRoute("/api/rooms/")({
	server: {
		handlers: {
			GET: async () => {
				const result = await listPublicRoomsAction()
				return Response.json(result)
			},
			POST: async ({ request }) => {
				const bodyResult = await parseRequestBody(request, createRoomApiBodySchema, "Invalid create room body")
				if (Result.isError(bodyResult)) {
					return Response.json(serializeErr(bodyResult.error), { status: 400 })
				}
				const result = await createRoomAction(request, bodyResult.value.name)
				return Response.json(result)
			},
		},
	},
})
