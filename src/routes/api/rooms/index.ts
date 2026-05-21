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
				const body = (await request.json()) as { name?: string }
				const name = body.name?.trim()
				if (!name) {
					return Response.json({ ok: false, error: { tag: "ValidationError", message: "Room name is required" } }, { status: 400 })
				}
				const result = await createRoomAction(request, name)
				return Response.json(result)
			},
		},
	},
})
