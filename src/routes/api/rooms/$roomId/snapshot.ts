import { createFileRoute } from "@tanstack/react-router"
import { getRoomSnapshotAction } from "@/lib/room-actions"

export const Route = createFileRoute("/api/rooms/$roomId/snapshot")({
	server: {
		handlers: {
			GET: async ({ params }) => {
				const result = await getRoomSnapshotAction(params.roomId)
				return Response.json(result)
			},
		},
	},
})
