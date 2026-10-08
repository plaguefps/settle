import { describe, expect } from "bun:test"
import { Option } from "effect"
import {
	decodeLobbySocketMessage,
	encodeLobbySocketMessage,
} from "@/shared/game/protocol/lobby-socket"
import { it } from "../../../alchemy-test"
import { rid } from "../../../helpers/test-ids"

const table = {
	roomId: rid("room-1"),
	name: "Table",
	hostName: "Ada",
	playerCount: 2,
	maxPlayers: 4,
	settings: { victoryPoints: 10, turnTimerSeconds: 60 },
}

describe("lobby socket messages", () => {
	it("decodes a room list frame into the public rooms", () => {
		const decoded = decodeLobbySocketMessage(
			'{"rooms":[{"roomId":"room-1","name":"Table","hostName":"Ada","playerCount":2,"maxPlayers":4,"settings":{"victoryPoints":10,"turnTimerSeconds":60}}]}',
		)
		expect(Option.isSome(decoded) ? decoded.value.rooms : null).toEqual([table])
	})

	it("rejects a non-json frame and accepts an empty list", () => {
		expect(Option.isNone(decodeLobbySocketMessage("not-json"))).toBe(true)
		const empty = decodeLobbySocketMessage('{"rooms":[]}')
		expect(Option.isSome(empty) ? empty.value.rooms : null).toEqual([])
	})

	it("encodes the same room list as one json object", () => {
		expect(encodeLobbySocketMessage({ rooms: [table] })).toBe(
			'{"rooms":[{"roomId":"room-1","name":"Table","hostName":"Ada","playerCount":2,"maxPlayers":4,"settings":{"victoryPoints":10,"turnTimerSeconds":60}}]}',
		)
	})
})
