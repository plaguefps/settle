import { describe, expect, test } from "bun:test"
import { collectSoundIntentsFromLogEntries } from "@/frontend/audio/sound-log-dispatcher"
import { asUserId } from "../../helpers/test-ids"

describe("collectSoundIntentsFromLogEntries", () => {
	test("maps rolled dice to sprite plus robber on seven", () => {
		const intents = collectSoundIntentsFromLogEntries([
			{ kind: "rolled", userId: asUserId("u1"), dice: [2, 4] },
		])
		expect(intents).toEqual([{ kind: "dice_roll" }])

		const seven = collectSoundIntentsFromLogEntries([
			{ kind: "rolled", userId: asUserId("u1"), dice: [4, 3] },
		])
		expect(seven).toEqual([{ kind: "dice_roll" }, { kind: "sound", id: "robber" }])
	})

	test("maps knight, robber move, builds, and trades", () => {
		expect(
			collectSoundIntentsFromLogEntries([
				{ kind: "activated_dev_card", userId: asUserId("u1"), cardType: "knight" },
			]),
		).toEqual([{ kind: "sound", id: "robber" }])

		expect(
			collectSoundIntentsFromLogEntries([
				{ kind: "moved_robber", userId: asUserId("u1"), hexId: 2 },
			]),
		).toEqual([{ kind: "sound", id: "move_robber" }])

		expect(
			collectSoundIntentsFromLogEntries([{ kind: "built", userId: asUserId("u1"), piece: "road" }]),
		).toEqual([{ kind: "sound", id: "road_built" }])

		expect(
			collectSoundIntentsFromLogEntries([
				{ kind: "built", userId: asUserId("u1"), piece: "settlement" },
			]),
		).toEqual([{ kind: "sound", id: "building_built" }])

		expect(
			collectSoundIntentsFromLogEntries([
				{
					kind: "offered_trade",
					userId: asUserId("u1"),
					offer: {},
					request: {},
					offerAny: false,
					requestAny: false,
				},
			]),
		).toEqual([{ kind: "sound", id: "trade_offered" }])

		expect(
			collectSoundIntentsFromLogEntries([
				{
					kind: "accepted_trade",
					fromUserId: asUserId("u1"),
					toUserId: asUserId("u2"),
					gave: {},
					took: {},
					offerAny: false,
					requestAny: false,
				},
			]),
		).toEqual([{ kind: "sound", id: "trade_completed" }])

		expect(
			collectSoundIntentsFromLogEntries([
				{ kind: "bank_traded", userId: asUserId("u1"), gave: {}, took: {} },
			]),
		).toEqual([{ kind: "sound", id: "trade_completed" }])

		expect(
			collectSoundIntentsFromLogEntries([{ kind: "bought_dev_card", userId: asUserId("u1") }]),
		).toEqual([{ kind: "sound", id: "trade_completed" }])
	})

	test("ignores non-sound log kinds", () => {
		expect(
			collectSoundIntentsFromLogEntries([{ kind: "hex_produced", hexId: 1, grants: [] }]),
		).toEqual([])
	})
})
