import { describe, expect, mock } from "bun:test"
import { beforeEach, test } from "../../alchemy-test"
import { uid } from "../../helpers/test-ids"

const playSound = mock(() => {})
const playNextDiceRoll = mock(() => {})

void mock.module("@/frontend/audio/sfx-manager", () => ({
	preloadAllSfx: () => {},
	resetSfxSession: () => {},
	playSound,
	playNextDiceRoll,
	playTimerEnding: () => {},
	stopTimerEnding: () => {},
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
import type { GameLogEntry } from "@/shared/game/protocol/state/log"
import { act, render } from "@testing-library/react"
import { AudioProvider } from "@/frontend/audio/audio-provider"
import { RoomViewerStateProvider } from "@/frontend/components/game-room/room-viewer-state-context"
import { setupJsdomGlobals } from "../helpers/jsdom-globals"

setupJsdomGlobals()

function makeTurnSeparatorLog(length: number): GameLogEntry[] {
	return Array.from({ length }, (_, index) => ({
		kind: "turn_separator" as const,
		userId: `user-${index}`,
	}))
}

function makePublicState(
	overrides: Pick<GamePublicState, "currentPlayerId" | "actionLog"> &
		Partial<Pick<GamePublicState, "longestRoadPlayerId" | "largestArmyPlayerId">>,
): GamePublicState {
	return {
		longestRoadPlayerId: null,
		largestArmyPlayerId: null,
		activeTradeOffers: [],
		...overrides,
	} as unknown as GamePublicState
}

function TestTree({
	publicState,
	viewerUserId,
}: {
	publicState: GamePublicState
	viewerUserId: ReturnType<typeof uid>
}) {
	return (
		<RoomViewerStateProvider
			publicState={publicState}
			privateState={null}
			viewerUserId={viewerUserId}
		>
			<AudioProvider>
				<div />
			</AudioProvider>
		</RoomViewerStateProvider>
	)
}

beforeEach(() => {
	playSound.mockClear()
	playNextDiceRoll.mockClear()
})

describe("useGameSounds", () => {
	test("re-baselines state sounds on log shrink without spurious your_turn", () => {
		const viewerUserId = uid("viewer-1")
		const longLog = makeTurnSeparatorLog(5)

		const { rerender } = render(
			<TestTree
				viewerUserId={viewerUserId}
				publicState={makePublicState({
					currentPlayerId: uid("other-1"),
					actionLog: longLog,
				})}
			/>,
		)

		playSound.mockClear()

		const shrunkLog = makeTurnSeparatorLog(1)
		act(() => {
			rerender(
				<TestTree
					viewerUserId={viewerUserId}
					publicState={makePublicState({
						currentPlayerId: viewerUserId,
						actionLog: shrunkLog,
					})}
				/>,
			)
		})

		expect(playSound).not.toHaveBeenCalledWith("your_turn")
		expect(playSound).not.toHaveBeenCalledWith("bonus_earned")
	})
})
