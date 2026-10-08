import { describe, expect } from "bun:test"
import {
	computeMasterVolumeAdjustment,
	MASTER_VOLUME_HOTKEY_STEP,
} from "@/frontend/audio/adjust-master-volume"
import { test } from "../../alchemy-test"

describe("computeMasterVolumeAdjustment", () => {
	test("raises master volume by the hotkey step", () => {
		expect(
			computeMasterVolumeAdjustment(
				{ masterVolume: 0.5, masterMuted: false },
				MASTER_VOLUME_HOTKEY_STEP,
			),
		).toEqual({
			volume: 0.55,
			unmute: false,
		})
	})

	test("lowers master volume by the hotkey step", () => {
		expect(
			computeMasterVolumeAdjustment(
				{ masterVolume: 0.5, masterMuted: false },
				-MASTER_VOLUME_HOTKEY_STEP,
			),
		).toEqual({
			volume: 0.45,
			unmute: false,
		})
	})

	test("clamps volume to the 0-1 range", () => {
		expect(
			computeMasterVolumeAdjustment(
				{ masterVolume: 0.98, masterMuted: false },
				MASTER_VOLUME_HOTKEY_STEP,
			),
		).toEqual({
			volume: 1,
			unmute: false,
		})
		expect(
			computeMasterVolumeAdjustment(
				{ masterVolume: 0.02, masterMuted: false },
				-MASTER_VOLUME_HOTKEY_STEP,
			),
		).toEqual({
			volume: 0,
			unmute: false,
		})
	})

	test("unmutes when raising volume while muted", () => {
		expect(
			computeMasterVolumeAdjustment(
				{ masterVolume: 0.6, masterMuted: true },
				MASTER_VOLUME_HOTKEY_STEP,
			),
		).toEqual({
			volume: 0.6,
			unmute: true,
		})
	})

	test("does not unmute when lowering volume while muted", () => {
		expect(
			computeMasterVolumeAdjustment(
				{ masterVolume: 0.6, masterMuted: true },
				-MASTER_VOLUME_HOTKEY_STEP,
			),
		).toEqual({
			volume: 0.55,
			unmute: false,
		})
	})
})
