import { Array, Effect, Option } from "effect"
import { Locator } from "effect/ui/testing"
import { afterEach, beforeEach, describe, expect, vi } from "vite-plus/test"
import { reply } from "../fakes/fake-server"
import { code, origin } from "../fixtures/room-fixture"
import { byId, openTab, play, refuses } from "../harness/room-play"

const guest = reply(200, '{"account":null,"providers":["discord"]}')

const ada = reply(200, '{"account":{"name":"Ada"},"providers":["discord"]}')

const discord = "https://discord.com/api/oauth2/authorize?state=1"

const status = Locator.attr("data-slot", "account")

/** Where the page sent the browser. */
const left = vi.fn<Location["assign"]>()

beforeEach(() => {
	vi.stubGlobal("window", { location: { assign: left } })
})

afterEach(() => {
	vi.unstubAllGlobals()
	left.mockClear()
})

describe("account", () => {
	play("offers no sign-in that the server cannot do", () =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.none())

			yield* tab.expect(byId("create-room")).toExist()
			yield* tab.expect(status).toHaveText("")
		}),
	)

	play("lets a guest play when nobody can say who is signed in", room =>
		Effect.gen(function* () {
			room.accounts.splice(0, 1, reply(500, "{}"))
			const tab = yield* openTab(Option.none())

			yield* tab.expect(byId("create-room")).toHaveAttribute("aria-disabled", false)
			yield* tab.expect(status).toHaveText("")
		}),
	)

	play("leaves an invite for Discord, to come back to the same room", room =>
		Effect.gen(function* () {
			room.accounts.splice(0, 1, guest)
			const tab = yield* openTab(Option.some(code))

			room.replies.push(
				reply(409, '{"kind":"no-seat"}'),
				reply(200, `{"url":"${discord}","redirect":true}`),
			)
			yield* refuses(room.dial(0))
			yield* tab.click("Sign in with Discord")

			expect(Array.drop(room.requests, 1)).toEqual([
				{
					method: "POST",
					url: `${origin}/api/auth/sign-in/social`,
					body: `{"provider":"discord","callbackURL":"${origin}/r/${code}","errorCallbackURL":"${origin}/r/${code}"}`,
				},
			])
			expect(left.mock.calls).toEqual([[discord]])
			// The browser's Back button may show this very page again.
			yield* tab.expect(byId("sign-in-discord")).toHaveAttribute("aria-disabled", false)
		}),
	)

	play("says when it could not reach Discord, and can try again", room =>
		Effect.gen(function* () {
			room.accounts.splice(0, 1, guest)
			const tab = yield* openTab(Option.none())

			room.replies.push(reply(500, "{}"))
			yield* tab.click("Sign in with Discord")
			yield* tab.expect(byId("status-banner")).toHaveText(/Sign-in did not work/)
			yield* tab.expect(byId("sign-in-discord")).toHaveAttribute("aria-disabled", false)
			expect(left).not.toHaveBeenCalled()
		}),
	)

	play("names who is signed in, and signs them out", room =>
		Effect.gen(function* () {
			room.accounts.splice(0, 1, ada, guest)
			const tab = yield* openTab(Option.none())

			yield* tab.expect(status).toHaveText(/Signed in as Ada/)
			room.replies.push(reply(200, '{"success":true}'))
			yield* tab.click("Sign out")
			expect(Array.map(room.requests, ({ url }) => url)).toEqual([`${origin}/api/auth/sign-out`])
			yield* tab.expect(status).toHaveText("Sign in with Discord")
		}),
	)

	play("keeps the player signed in when signing out fails", room =>
		Effect.gen(function* () {
			room.accounts.splice(0, 1, ada)
			const tab = yield* openTab(Option.none())

			room.replies.push(reply(500, "{}"))
			yield* tab.click("Sign out")
			yield* tab.expect(byId("status-banner")).toHaveText(/Could not sign you out/)
			yield* tab.expect(status).toHaveText(/Signed in as Ada/)
		}),
	)

	play("says why a sign-in that led back here failed", () =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.none(), Option.some("access_denied"))

			yield* tab.expect(byId("status-banner")).toHaveText(/Sign-in was cancelled/)
		}),
	)
})
