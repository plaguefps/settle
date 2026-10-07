import { describe, expect } from "bun:test"
import { Option } from "effect"
import * as S from "effect/Schema"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest, toPublicState } from "@/shared/game/core/state-types"
import { createEnvelope, parseMessage } from "@/shared/game/protocol"
import { GamePublicStateSchema } from "@/shared/game/protocol/state/game"
import { it } from "../../../alchemy-test"

const decodePublicState = S.decodeUnknownOption(GamePublicStateSchema)

describe("room socket public frames", () => {
	it("decodes the public snapshot the room broadcasts", () => {
		const state = createInitialGameStateForTest(
			"room-1",
			"Harbor",
			"host",
			"Ada",
			defaultRoomSettings(),
		)
		const frame = JSON.stringify(createEnvelope("event", "public", toPublicState(state)))
		const message = parseMessage(frame)
		const decoded = decodePublicState(message?.payload)

		expect(message?.type).toBe("event")
		expect(message?.name).toBe("public")
		expect(Option.isSome(decoded) ? decoded.value.phase : "rejected").toBe("lobby")
		expect(Option.isSome(decoded) ? decoded.value.name : "rejected").toBe("Harbor")
		expect(Option.isSome(decoded) ? decoded.value.roomId : "rejected").toBe("room-1")
		expect(
			Option.isSome(decoded) ? decoded.value.players.map(player => player.displayName) : [],
		).toEqual(["Ada"])
	})

	it("rejects a non-json frame and a private frame", () => {
		expect(parseMessage("not-json")).toBe(null)
		const privateFrame = parseMessage(
			JSON.stringify(createEnvelope("event", "private", { hand: [] })),
		)
		expect(privateFrame?.name).toBe("private")
		expect(Option.isSome(decodePublicState(privateFrame?.payload)) ? "decoded" : "rejected").toBe(
			"rejected",
		)
	})
})
