import { roomPaths } from "@settle/protocol"
import { picture } from "@settle/server/test/in-process"
import { byId } from "@settle/web/test/harness/play"
import { Array, Effect } from "effect"
import { Locator } from "effect/ui/testing"
import { describe, expect } from "vite-plus/test"
import { createRoom, expectConverged, invitePath, joinRoom, play, roomCode, turn } from "./table"

const seats = Locator.attr("aria-label", "Seats")

const avatars = Locator.attr("data-slot", "avatar")

describe("signed-in players", () => {
	play("sit under their own names and pictures, beside a guest", table =>
		Effect.gen(function* () {
			const A = yield* table.openAs("Ada", "/")
			yield* A.page.click("Create a room")
			yield* A.page.expect(Locator.text("You are Ada")).toExist()

			const B = yield* table.openAs("Grace Hopper", invitePath(table))
			yield* B.page.click("Join this room")
			const C = yield* joinRoom(table)

			yield* A.page.expect(seats).toHaveText(/Grace Hopper.*Orange/)
			yield* C.page.expect(Locator.text("You are Orange")).toExist()
			yield* C.page.expect(seats).toHaveText(/Ada host.*Grace Hopper|Grace Hopper.*Ada host/)
			yield* C.page.expect(avatars).toHaveCount(2)

			yield* A.page.click("Start game with 3 players")
			yield* B.page.expect(turn).toHaveText("Ada is placing a settlement")
			yield* C.page.expect(avatars).toHaveCount(2)
			yield* expectConverged(table, [A, B, C])
		}),
	)

	play("leave their name with their seat", table =>
		Effect.gen(function* () {
			const A = yield* createRoom(table)
			const B = yield* table.openAs("Grace Hopper", invitePath(table))

			yield* B.page.click("Join this room")
			yield* A.page.click(byId("remove-seat-B"))
			yield* joinRoom(table)
			yield* A.page.expect(seats).toHaveText(/Blue/)
			yield* A.page.expect(avatars).toHaveCount(0)
		}),
	)

	play("show a picture to those who know the room, and never whose account it is", table =>
		Effect.gen(function* () {
			const A = yield* table.openAs("Ada", "/")
			yield* A.page.click("Create a room")

			const ask = (key: string) =>
				Effect.promise(() =>
					table.room.fetch(
						new Request(`https://settle.test${roomPaths.avatar(roomCode(table), key)}`),
					),
				)

			const found = yield* ask(picture.key)
			expect(found.status).toBe(200)
			expect(found.headers.get("content-type")).toBe("image/webp")
			const body = yield* Effect.promise(() => found.arrayBuffer())
			expect(new Uint8Array(body)).toEqual(picture.bytes)
			const missing = yield* ask("c3d4")
			expect(missing.status).toBe(404)
			expect(
				Array.join(
					Array.flatMap(A.dials, ({ frames }) => frames),
					"",
				),
			).not.toContain("80351110224678912")
		}),
	)
})
