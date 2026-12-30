import { chosenPart, movedClose, roomPaths } from "@settle/protocol"
import { picture } from "@settle/server/test/in-process"
import { byId } from "@settle/web/test/harness/play"
import { Array, Effect, Option, String as Str } from "effect"
import { Locator } from "effect/ui/testing"
import { describe, expect } from "vite-plus/test"
import {
	away,
	closed,
	closes,
	createRoom,
	dialed,
	drops,
	expectConverged,
	invitePath,
	joinRoom,
	namesAt,
	passes,
	play,
	roomCode,
	status,
	turn,
} from "./table"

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
			const names = yield* namesAt(table)

			yield* A.page.expect(seats).toHaveText(new RegExp(`Grace Hopper.*${names("C")}`))
			yield* C.page.expect(Locator.text(`You are ${names("C")}`)).toExist()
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
			const names = yield* namesAt(table)

			expect(names("B")).toMatch(/^[A-Z][a-z]+#\d{4}$/)
			yield* A.page.expect(seats).toHaveText(new RegExp(names("B")))
			yield* A.page.expect(avatars).toHaveCount(0)
		}),
	)

	play("keep one seat when they join from another browser, and take it back when they ask", table =>
		Effect.gen(function* () {
			const A = yield* createRoom(table)
			const laptop = yield* table.openAs("Grace Hopper", invitePath(table))
			yield* laptop.page.click("Join this room")
			const C = yield* joinRoom(table)
			const names = yield* namesAt(table)

			const phone = yield* table.openAs("Grace Hopper", invitePath(table))
			yield* phone.page.click("Join this room")
			yield* phone.page.expect(Locator.text("You are Grace Hopper")).toExist()
			yield* A.page
				.expect(seats)
				.toHaveText(new RegExp(`${names("A")}.*Grace Hopper.*${names("C")}`))
			yield* A.page.expect(byId("add-bot")).toExist()

			const moved = Option.some(movedClose.code)
			expect(closed(laptop)).toEqual([Option.none(), moved])
			yield* laptop.page.expect(status).toHaveText(/Playing in another browser\./)

			// Neither browser takes the seat by itself.
			yield* passes(table, "60 seconds")
			expect(dialed(laptop)).toHaveLength(2)

			// A running game is closed to newcomers, but not to its own players.
			yield* A.page.click("Start game with 3 players")
			yield* phone.page.expect(turn).toHaveText(`${names("A")} is placing a settlement`)
			yield* laptop.page.click("Play here")
			yield* laptop.page.expect(turn).toHaveText(`${names("A")} is placing a settlement`)
			yield* phone.page.expect(status).toHaveText(/Playing in another browser\./)
			yield* expectConverged(table, [A, laptop, C])
		}),
	)

	play("lose no seat to a browser that was offline as they left it", table =>
		Effect.gen(function* () {
			const A = yield* createRoom(table)
			const laptop = yield* table.openAs("Grace Hopper", invitePath(table))
			yield* laptop.page.click("Join this room")
			yield* joinRoom(table)
			yield* A.page.click("Start game with 3 players")
			const names = yield* namesAt(table)

			yield* drops(laptop)
			const phone = yield* table.openAs("Grace Hopper", invitePath(table))
			yield* phone.page.click("Join this room")
			yield* phone.page.expect(turn).toHaveText(`${names("A")} is placing a settlement`)

			yield* passes(table, "20 seconds")
			yield* laptop.page.expect(status).toHaveText(/Playing in another browser\./)
			expect(closed(phone)).toEqual([Option.none(), Option.none()])
		}),
	)

	play("tell a browser that was offline in the lobby where they went", table =>
		Effect.gen(function* () {
			yield* createRoom(table)
			const laptop = yield* table.openAs("Grace Hopper", invitePath(table))
			yield* laptop.page.click("Join this room")
			yield* drops(laptop)

			const phone = yield* table.openAs("Grace Hopper", invitePath(table))
			yield* phone.page.click("Join this room")

			yield* passes(table, "20 seconds")
			yield* laptop.page.expect(status).toHaveText(/Playing in another browser\./)
			expect(closed(phone)).toEqual([Option.none(), Option.none()])
		}),
	)

	play("keep the host's seat, alone in the room, from another browser", table =>
		Effect.gen(function* () {
			const laptop = yield* table.openAs("Ada", "/")
			yield* laptop.page.click("Create a room")
			const phone = yield* table.openAs("Ada", invitePath(table))
			yield* phone.page.click("Join this room")

			yield* laptop.page.expect(status).toHaveText(/Playing in another browser\./)
			yield* phone.page.expect(seats).toHaveText(/Ada host/)

			// The browser left behind closes, and the room stays the phone's.
			yield* closes(laptop)
			yield* joinRoom(table)
			yield* joinRoom(table)
			yield* phone.page.click("Start game with 3 players")
			yield* phone.page.expect(turn).toHaveText(/settlement/)
		}),
	)

	play("take back a seat that a bot plays, from another browser", table =>
		Effect.gen(function* () {
			const laptop = yield* table.openAs("Ada", "/")
			yield* laptop.page.click("Create a room")
			const B = yield* joinRoom(table)
			yield* joinRoom(table)
			yield* laptop.page.click("Start game with 3 players")
			yield* passes(table, "3 minutes")
			yield* laptop.page.expect(status).toHaveText(/Disconnected for inactivity\./)
			yield* B.page.expect(away("A")).toExist()

			const phone = yield* table.openAs("Ada", invitePath(table))
			yield* phone.page.click("Join this room")
			yield* B.page.expect(away("A")).toBeAbsent()
			yield* phone.page.expect(turn).toExist()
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
			).not.toMatch(/80351110224678912|account-/)
		}),
	)
})

describe("guests", () => {
	const open = byId("rename-open")
	const rename = byId("rename")

	play("change their name in the lobby, keep their number, and are held to it in the game", table =>
		Effect.gen(function* () {
			const A = yield* createRoom(table)
			const B = yield* joinRoom(table)
			const C = yield* joinRoom(table)
			const before = yield* namesAt(table)
			const number = Str.slice(chosenPart(before("B")).length)(before("B"))

			yield* B.page.click(open)
			yield* B.page.expect(rename).toHaveValue(chosenPart(before("B")))
			yield* B.page.type(rename, "Bob#1")
			yield* B.page.click(byId("rename-save"))
			yield* B.page.expect(byId("rename-problem")).toHaveText(/Leave out the #/)
			yield* B.page.type(rename, "Bob")
			yield* B.page.submit(rename)
			yield* B.page.expect(rename).toBeAbsent()

			for (const { page } of [A, B, C])
				yield* page.expect(seats).toHaveText(new RegExp(`Bob${number}`))

			// A slip still open as the host starts goes with the lobby.
			yield* C.page.click(open)
			yield* C.page.type(rename, "Too late")
			yield* A.page.click("Start game with 3 players")
			yield* C.page.expect(rename).toBeAbsent()
			yield* C.page.expect(open).toBeAbsent()
			const names = yield* namesAt(table)
			expect(names("B")).toBe(`Bob${number}`)
			expect(names("C")).toBe(before("C"))
			yield* expectConverged(table, [A, B, C])
		}),
	)

	play("alone may change their name, as an account has one of its own", table =>
		Effect.gen(function* () {
			const A = yield* table.openAs("Ada", "/")

			yield* A.page.click("Create a room")
			yield* A.page.expect(Locator.text("You are Ada")).toExist()
			yield* A.page.expect(open).toBeAbsent()
		}),
	)
})
