import type { RoomSnapshot } from "@settle/protocol"
import { Array, Effect, Option } from "effect"
import { Locator } from "effect/ui/testing"
import { describe, expect } from "vite-plus/test"
import { type SoundSettings } from "../../src/audio/settings"
import { purchaseGame } from "../fixtures/game-fixture"
import { code, frameOf, rollGame } from "../fixtures/room-fixture"
import { byId, opens, openTab, passes, play, type ScriptedRoom } from "../harness/room-play"

const table = frameOf({ game: rollGame, viewer: "A", version: 7 })

/** The host's tab of a room whose game has not begun. */
const lobby: RoomSnapshot = {
	...table,
	version: 3,
	stage: {
		kind: "lobby",
		viewer: "A",
		host: "A",
		board: rollGame.board,
		seats: Array.map(["A", "B", "C", "D"] as const, id => ({ id, claimed: id !== "D" })),
	},
}

const volume = Locator.inside(byId("sound-open"), Locator.attr("data-slot", "volume"))

const slider = byId("volume")

const settingsHeard = ({ sounds }: ScriptedRoom) =>
	Array.flatMap(sounds, event => (event.kind === "sound" ? [event.settings] : []))

const ticks = ({ sounds }: ScriptedRoom) =>
	Array.filter(sounds, event => event.kind === "play" && event.sound === "trade-proposed").length

const at = (volume: number, muted = false): SoundSettings => ({ volume, muted })

const tabAt = (sound: SoundSettings) => openTab(Option.some(code), Option.none(), sound)

describe("the volume", () => {
	for (const [where, view] of [
		["the lobby", lobby],
		["a game", table],
	] as const) {
		play(`goes up and down by the arrow keys in ${where}, and is heard once it stands`, room =>
			Effect.gen(function* () {
				const tab = yield* tabAt(at(80))

				yield* opens(room.dial(0), view)
				yield* tab.expect(volume).toHaveText("80%")

				yield* tab.press("ArrowUp")
				yield* tab.press("ArrowUp")
				yield* tab.press("ArrowUp")
				yield* tab.expect(volume).toHaveText("100%")

				yield* tab.press("ArrowDown")
				yield* tab.expect(volume).toHaveText("90%")
				yield* tab.expect(byId("volume-status")).toHaveText("Volume 90%")
				yield* tab.expect(byId("volume-status")).toHaveAttribute("aria-live", "polite")
				expect(settingsHeard(room)).toEqual([at(90), at(100), at(100), at(90)])

				expect(ticks(room)).toBe(0)
				yield* passes("1 second")
				expect(ticks(room)).toBe(1)
			}),
		)
	}

	play("goes down to nothing without a sound, and stays there", room =>
		Effect.gen(function* () {
			const tab = yield* tabAt(at(10))

			yield* opens(room.dial(0), table)
			yield* tab.press("ArrowDown")
			yield* tab.press("ArrowDown")
			yield* tab.expect(volume).toHaveText("0%")
			yield* passes("1 second")
			expect(ticks(room)).toBe(0)
		}),
	)

	play("comes back from a mute by the up arrow alone", room =>
		Effect.gen(function* () {
			const tab = yield* tabAt(at(40, true))

			yield* opens(room.dial(0), table)
			yield* tab.expect(volume).toHaveText("Off")

			yield* tab.press("ArrowDown")
			yield* tab.expect(volume).toHaveText("Off")

			yield* tab.press("ArrowUp")
			yield* tab.expect(volume).toHaveText("40%")
		}),
	)

	play("leaves the arrows to a held modifier and to the open log", room =>
		Effect.gen(function* () {
			const tab = yield* tabAt(at(80))

			yield* opens(room.dial(0), table)
			yield* tab.press("ArrowUp", { ctrl: true })
			yield* tab.expectIgnored()
			yield* tab.press("ArrowUp", { shift: true })
			yield* tab.expectIgnored()

			yield* tab.click(byId("game-log-open"))
			yield* tab.press("ArrowDown")
			yield* tab.expectIgnored()

			yield* tab.click(byId("game-log-open"))
			yield* tab.press("ArrowDown")
			yield* tab.expect(volume).toHaveText("70%")
		}),
	)

	play("still changes while a piece waits for its place, which Escape puts back", room =>
		Effect.gen(function* () {
			const tab = yield* tabAt(at(80))

			yield* opens(room.dial(0), frameOf({ game: purchaseGame(), viewer: "A", version: 7 }))
			yield* tab.click(byId("build-road"))
			yield* tab.expect(byId("build-road")).toHaveAttribute("aria-pressed", "true")
			yield* tab.press("ArrowDown")
			yield* tab.expect(volume).toHaveText("70%")
			yield* tab.press("Escape")
			yield* tab.expect(byId("build-road")).toHaveAttribute("aria-pressed", "false")
		}),
	)

	play("is set by the slider and the switch under Sound", room =>
		Effect.gen(function* () {
			const tab = yield* tabAt(at(20))

			yield* opens(room.dial(0), table)
			yield* tab.click(byId("sound-open"))
			// The slider says each value itself.
			yield* tab.expect(byId("volume-status")).toHaveAttribute("aria-live", "off")
			yield* tab.expect(slider).toHaveAttribute("aria-valuetext", "20%")

			yield* tab.keydown(slider, "ArrowUp")
			yield* tab.expect(volume).toHaveText("30%")
			yield* tab.keydown(slider, "Home")
			yield* tab.expect(volume).toHaveText("0%")

			// A mute is an answer to what is heard, so leaving it is always heard.
			yield* tab.click(byId("mute"))
			yield* tab.expect(volume).toHaveText("Off")
			yield* tab.expect(byId("mute")).toHaveAttribute("aria-checked", "true")
			yield* tab.click(byId("mute"))
			yield* tab.expect(volume).toHaveText("10%")
			yield* tab.expect(byId("mute")).toHaveAttribute("aria-checked", "false")

			expect(settingsHeard(room)).toEqual([at(30), at(0), at(0, true), at(10)])
		}),
	)

	play("has no keys on the page that starts a room", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.none())

			yield* tab.press("ArrowUp")
			yield* tab.expectIgnored()
			expect(settingsHeard(room)).toEqual([])
		}),
	)
})
