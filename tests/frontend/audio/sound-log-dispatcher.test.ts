import { describe, expect } from "bun:test"
import { collectSoundIntentsFromLogEntries } from "@/frontend/audio/sound-log-dispatcher"
import { test } from "../../alchemy-test"
import { uid } from "../../helpers/test-ids"

describe("collectSoundIntentsFromLogEntries", () => {
	test("maps rolled dice to sprite plus robber on seven", () => {
		const intents = collectSoundIntentsFromLogEntries([
			{ kind: "rolled", userId: uid("u1"), dice: [2, 4] },
		])
		expect(intents).toEqual([{ kind: "dice_roll" }])

		const seven = collectSoundIntentsFromLogEntries([
			{ kind: "rolled", userId: uid("u1"), dice: [4, 3] },
		])
		expect(seven).toEqual([{ kind: "dice_roll" }, { kind: "sound", id: "robber" }])
	})

	test("maps knight, robber move, builds, and trades", () => {
		expect(
			collectSoundIntentsFromLogEntries([
				{ kind: "activated_dev_card", userId: uid("u1"), cardType: "knight" },
			]),
		).toEqual([{ kind: "sound", id: "robber" }])

		expect(
			collectSoundIntentsFromLogEntries([{ kind: "moved_robber", userId: uid("u1"), hexId: 2 }]),
		).toEqual([{ kind: "sound", id: "move_robber" }])

		expect(
			collectSoundIntentsFromLogEntries([{ kind: "built", userId: uid("u1"), piece: "road" }]),
		).toEqual([{ kind: "sound", id: "road_built" }])

		expect(
			collectSoundIntentsFromLogEntries([
				{ kind: "built", userId: uid("u1"), piece: "settlement" },
			]),
		).toEqual([{ kind: "sound", id: "building_built" }])

		expect(
			collectSoundIntentsFromLogEntries([
				{
					kind: "offered_trade",
					userId: uid("u1"),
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
					fromUserId: uid("u1"),
					toUserId: uid("u2"),
					gave: {},
					took: {},
					offerAny: false,
					requestAny: false,
				},
			]),
		).toEqual([{ kind: "sound", id: "trade_completed" }])

		expect(
			collectSoundIntentsFromLogEntries([
				{ kind: "bank_traded", userId: uid("u1"), gave: {}, took: {} },
			]),
		).toEqual([{ kind: "sound", id: "trade_completed" }])

		expect(
			collectSoundIntentsFromLogEntries([{ kind: "bought_dev_card", userId: uid("u1") }]),
		).toEqual([{ kind: "sound", id: "trade_completed" }])
	})

	test("ignores non-sound log kinds", () => {
		expect(
			collectSoundIntentsFromLogEntries([{ kind: "hex_produced", hexId: 1, grants: [] }]),
		).toEqual([])
	})
})
