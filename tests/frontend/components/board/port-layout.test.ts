import { describe, expect, it } from "bun:test"
import { boardPx } from "@/frontend/components/board/board-layout"
import {
	PORT_BOUNDS_SIGN_PAD,
	PORT_SIGN_RADIUS_AT_BASE,
	portBoundsSignRadius,
	portSignRadius,
} from "@/frontend/components/board/port-layout"

describe("port layout constants", () => {
	it("uses the same base radius for draw and bounds helpers", () => {
		const scale = 1.2
		expect(portSignRadius(scale)).toBe(boardPx(PORT_SIGN_RADIUS_AT_BASE) * scale)
		expect(portBoundsSignRadius(scale)).toBe(portSignRadius(scale) * PORT_BOUNDS_SIGN_PAD)
	})
})
