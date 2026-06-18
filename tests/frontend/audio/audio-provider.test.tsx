import { describe, expect, mock, test } from "bun:test"

void mock.module("@/frontend/audio/sfx-manager", () => ({
	preloadAllSfx: () => {},
	resetSfxSession: () => {},
	playSound: () => {},
	playNextDiceRoll: () => {},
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

import { render } from "@testing-library/react"
import { AudioProvider } from "@/frontend/audio/audio-provider"
import { RoomViewerStateProvider } from "@/frontend/components/game-room/room-viewer-state-context"
import { asUserId } from "../../helpers/test-ids"
import { setupJsdomGlobals } from "../helpers/jsdom-globals"

setupJsdomGlobals()

describe("AudioProvider", () => {
	test("mounts with room audio drivers inside the context provider", () => {
		expect(() =>
			render(
				<RoomViewerStateProvider
					publicState={null}
					privateState={null}
					viewerUserId={asUserId("viewer-1")}
				>
					<AudioProvider>
						<div data-testid="child" />
					</AudioProvider>
				</RoomViewerStateProvider>,
			),
		).not.toThrow()
	})
})
