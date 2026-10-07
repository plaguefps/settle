import { describe, expect } from "bun:test"
import { boardPx } from "@/frontend/components/board/board-layout"
import {
	PORT_BOUNDS_SIGN_PAD,
	PORT_RESOURCE_ICON_MULT,
	PORT_SIGN_RADIUS_AT_BASE,
	maxPortResourceIconLogicalPx,
	portBoundsSignRadius,
	portResourceIconSize,
	portSignRadius,
} from "@/frontend/components/board/port-layout"
import { PORT_SCALE_MAX } from "@/shared/game/board/port-scale"
import { it } from "../../../alchemy-test"

describe("port layout constants", () => {
	it("uses the same base radius for draw and bounds helpers", () => {
		const scale = 1.2
		expect(portSignRadius(scale)).toBe(boardPx(PORT_SIGN_RADIUS_AT_BASE) * scale)
		expect(portBoundsSignRadius(scale)).toBe(portSignRadius(scale) * PORT_BOUNDS_SIGN_PAD)
	})

	it("derives max resource icon size from worst-case port scale", () => {
		const signR = portSignRadius(PORT_SCALE_MAX)
		expect(maxPortResourceIconLogicalPx()).toBe(portResourceIconSize(signR))
		expect(portResourceIconSize(signR)).toBe(Math.round(signR * PORT_RESOURCE_ICON_MULT))
	})
})
