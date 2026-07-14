import { describe, expect, it } from "bun:test"
import {
	DEFAULT_CONNECT_DISPLAY_NAME,
	decodeGameRoomConnectQuery,
} from "@/backend/durable-objects/game-room-connect-query"
import { asReconnectToken, asUserId } from "@/shared/types/ids"

describe("decodeGameRoomConnectQuery", () => {
	it("decodes userId and applies defaults for missing displayName and token", () => {
		const query = decodeGameRoomConnectQuery(new URLSearchParams({ userId: "user-1" }))
		expect(query).toEqual({
			userId: asUserId("user-1"),
			displayName: DEFAULT_CONNECT_DISPLAY_NAME,
			token: null,
		})
	})

	it("preserves provided displayName and token", () => {
		const token = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
		const query = decodeGameRoomConnectQuery(
			new URLSearchParams({
				userId: "user-1",
				displayName: "Ada",
				token,
			}),
		)
		expect(query).toEqual({
			userId: asUserId("user-1"),
			displayName: "Ada",
			token: asReconnectToken(token),
		})
	})

	it("returns null when userId is missing", () => {
		expect(decodeGameRoomConnectQuery(new URLSearchParams({ displayName: "Ada" }))).toBeNull()
	})
})
