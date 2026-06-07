import { describe, expect, it, mock, beforeEach } from "bun:test"
import { render, cleanup } from "@testing-library/react"
import { JSDOM } from "jsdom"
import { GameBoardCanvas } from "@/frontend/components/board/game-board-canvas"
import { toPublicState } from "@/shared/game/core/state-types"
import { testBoard, testGameState } from "../../../helpers/board-fixture"

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>")
Object.assign(globalThis, {
	document: dom.window.document,
	window: dom.window,
	HTMLElement: dom.window.HTMLElement,
	ResizeObserver: class {
		constructor(private readonly cb: ResizeObserverCallback) {}
		observe(el: Element) {
			const rect = (el as HTMLElement).getBoundingClientRect?.() ?? { width: 320, height: 280 }
			this.cb(
				[
					{
						target: el,
						contentRect: rect,
					} as ResizeObserverEntry,
				],
				this,
			)
		}
		unobserve() {}
		disconnect() {}
	},
})

const mockScene = {
	renderState: mock(() => {}),
	play: mock(async () => {}),
	resize: mock(() => {}),
	updatePanelAnchors: mock(() => {}),
	setView: mock(() => {}),
	getView: mock(() => ({ panX: 0, panY: 0, zoom: 1 })),
	destroy: mock(() => {}),
}

void mock.module("@/frontend/components/board/pixi/board-scene", () => ({
	createBoardScene: mock(async () => mockScene),
}))

describe("GameBoardCanvas", () => {
	beforeEach(() => {
		mockScene.renderState.mockClear()
		mockScene.destroy.mockClear()
		mockScene.resize.mockClear()
		cleanup()
	})

	it("mounts and unmounts cleanly", async () => {
		const board = testBoard(1)
		const publicState = toPublicState({
			...testGameState(2),
			board,
			phase: "playing",
		})

		const { unmount } = render(
			<div style={{ width: 400, height: 400 }}>
				<GameBoardCanvas board={board} gameState={publicState} onIntersectionClick={() => {}} />
			</div>,
		)

		await new Promise(r => setTimeout(r, 20))
		unmount()
		expect(mockScene.destroy).toHaveBeenCalled()
	})

	it("resize recalculates board bounds", async () => {
		const board = testBoard(2)
		const publicState = toPublicState({
			...testGameState(2),
			board,
		})

		render(
			<div style={{ width: 320, height: 280 }}>
				<GameBoardCanvas board={board} gameState={publicState} />
			</div>,
		)

		await new Promise(r => setTimeout(r, 30))
		expect(mockScene.resize).toHaveBeenCalled()
	})
})
