import { describe, expect, mock } from "bun:test"
import { afterEach, beforeEach, test } from "../../alchemy-test"
import { uid } from "../../helpers/test-ids"

const playTimerEnding = mock(() => {})
const stopTimerEnding = mock(() => {})

void mock.module("@/frontend/audio/sfx-manager", () => ({
	preloadAllSfx: () => {},
	resetSfxSession: () => {},
	playSound: () => {},
	playNextDiceRoll: () => {},
	playTimerEnding,
	stopTimerEnding,
}))

void mock.module("howler", () => ({
	Howl: class Howl {
		volume() {
			return this
		}
		play() {
			return 0
		}
		stop() {}
		unload() {}
	},
	Howler: {
		volume: () => {},
		ctx: null,
	},
}))

import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { act, render } from "@testing-library/react"
import { AudioProvider } from "@/frontend/audio/audio-provider"
import { RoomViewerStateProvider } from "@/frontend/components/game-room/room-viewer-state-context"
import { setupJsdomGlobals } from "../helpers/jsdom-globals"

setupJsdomGlobals()

const FIXED_NOW = 1_000_000
let dateNow = FIXED_NOW
let originalDateNow = Date.now

function makePublicState(
	overrides: Partial<Pick<GamePublicState, "turnDeadlineMs" | "activeTradeOffers">>,
): GamePublicState {
	return {
		currentPlayerId: null,
		actionLog: [],
		longestRoadPlayerId: null,
		largestArmyPlayerId: null,
		activeTradeOffers: [],
		...overrides,
	} as unknown as GamePublicState
}

function TestTree({ publicState }: { publicState: GamePublicState }) {
	return (
		<RoomViewerStateProvider
			publicState={publicState}
			privateState={null}
			viewerUserId={uid("viewer-1")}
		>
			<AudioProvider>
				<div />
			</AudioProvider>
		</RoomViewerStateProvider>
	)
}

async function advancePollInterval(): Promise<void> {
	await act(async () => {
		await new Promise(resolve => setTimeout(resolve, 300))
	})
}

beforeEach(() => {
	playTimerEnding.mockClear()
	stopTimerEnding.mockClear()
	dateNow = FIXED_NOW
	originalDateNow = Date.now
	Date.now = () => dateNow
})

afterEach(() => {
	Date.now = originalDateNow
})

describe("useTimerEndingSounds", () => {
	test("plays timer_ending once when a deadline enters the warning zone", () => {
		render(<TestTree publicState={makePublicState({ turnDeadlineMs: dateNow + 3_000 })} />)

		expect(playTimerEnding).toHaveBeenCalledTimes(1)
	})

	test("plays timer_ending once when multiple deadlines enter the warning zone together", () => {
		render(
			<TestTree
				publicState={makePublicState({
					turnDeadlineMs: dateNow + 3_000,
					activeTradeOffers: [
						{ id: "offer-1", expiresAt: dateNow + 2_000 },
					] as unknown as GamePublicState["activeTradeOffers"],
				})}
			/>,
		)

		expect(playTimerEnding).toHaveBeenCalledTimes(1)
	})

	test("does not replay timer_ending on subsequent polls for the same deadline", async () => {
		render(<TestTree publicState={makePublicState({ turnDeadlineMs: dateNow + 3_000 })} />)
		expect(playTimerEnding).toHaveBeenCalledTimes(1)

		playTimerEnding.mockClear()
		await advancePollInterval()

		expect(playTimerEnding).not.toHaveBeenCalled()
	})

	test("stops timer_ending when the deadline leaves the warning zone", async () => {
		const { rerender } = render(
			<TestTree publicState={makePublicState({ turnDeadlineMs: dateNow + 3_000 })} />,
		)
		expect(playTimerEnding).toHaveBeenCalledTimes(1)

		act(() => {
			rerender(<TestTree publicState={makePublicState({ turnDeadlineMs: dateNow + 30_000 })} />)
		})

		await advancePollInterval()

		expect(stopTimerEnding).toHaveBeenCalledTimes(1)
	})
})
