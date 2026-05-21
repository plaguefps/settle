import { createFileRoute } from "@tanstack/react-router"
import { joinRoomAction } from "@/lib/room-actions"

export const Route = createFileRoute("/api/rooms/$roomId/join")({
	server: {
		handlers: {
			POST: async ({ request, params }) => {
				const result = await joinRoomAction(request, params.roomId)
				return Response.json(result)
			},
		},
	},
})
