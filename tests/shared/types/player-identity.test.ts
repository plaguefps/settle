import { describe, expect, it } from "bun:test"
import {
	identityFromGuest,
	identityFromSession,
	pickPlayerIdentity,
} from "@/shared/types/player-identity"

describe("identityFromSession", () => {
	it("uses the session user id and normalized display name", () => {
		expect(
			identityFromSession({
				user: { id: "user-1", name: "  Alice  " },
			}),
		).toEqual({
			userId: "user-1",
			displayName: "Alice",
		})
	})

	it("falls back when the session name is empty", () => {
		expect(
			identityFromSession({
				user: { id: "user-1", name: "   " },
			}),
		).toEqual({
			userId: "user-1",
			displayName: "Player",
		})
	})
})

describe("identityFromGuest", () => {
	it("builds guest identity from cookie fields", () => {
		expect(identityFromGuest("guest-abc", "Guest1234")).toEqual({
			userId: "guest-abc",
			displayName: "Guest1234",
		})
	})

	it("rejects empty user ids", () => {
		expect(identityFromGuest("", "Guest")).toBeNull()
		expect(identityFromGuest("   ", "Guest")).toBeNull()
	})

	it("defaults the display name to Guest", () => {
		expect(identityFromGuest("guest-abc", "")).toEqual({
			userId: "guest-abc",
			displayName: "Guest",
		})
	})
})

describe("pickPlayerIdentity", () => {
	it("prefers the authenticated session over guest cookies", () => {
		expect(
			pickPlayerIdentity(
				{ user: { id: "user-1", name: "Alice" } },
				{ userId: "guest-abc", displayName: "Guest1234" },
			),
		).toEqual({
			userId: "user-1",
			displayName: "Alice",
		})
	})

	it("returns guest identity when no session exists", () => {
		expect(pickPlayerIdentity(null, { userId: "guest-abc", displayName: "Guest1234" })).toEqual({
			userId: "guest-abc",
			displayName: "Guest1234",
		})
	})

	it("returns null when neither session nor guest identity is available", () => {
		expect(pickPlayerIdentity(null, null)).toBeNull()
		expect(pickPlayerIdentity(undefined, { userId: "   ", displayName: "Guest" })).toBeNull()
	})
})
