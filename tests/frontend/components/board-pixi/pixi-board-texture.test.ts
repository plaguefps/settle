import { describe, expect } from "bun:test"
import { maxPortIconTexturePx } from "@/frontend/components/board-pixi/pixi-board-texture"
import { maxPortResourceIconLogicalPx } from "@/frontend/components/board/port-layout"
import { it } from "../../../alchemy-test"

describe("maxPortIconTexturePx", () => {
	it("scales logical icon size by device DPR cap", () => {
		const dpr = Math.min(globalThis.window?.devicePixelRatio ?? 1, 2.5)
		expect(maxPortIconTexturePx()).toBe(Math.ceil(maxPortResourceIconLogicalPx() * dpr))
	})
})
