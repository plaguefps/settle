import { createFileRoute } from "@tanstack/react-router"
import { createRoomAction, listPublicRoomsAction } from "@/lib/room-actions"

export const Route = createFileRoute("/api/rooms/")({
	server: {
		handlers: {
			GET: async () => {
				const result = await listPublicRoomsAction()
				return Response.json(result)
			},
			POST: async ({ request }) => {
				const result = await createRoomAction(request)
				return Response.json(result)
			},
		},
	},
})
