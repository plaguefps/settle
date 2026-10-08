import { describe, expect } from "bun:test"
import {
	identityFromGuest,
	identityFromSession,
	pickPlayerIdentity,
} from "@/shared/types/player-identity"
import { it } from "../../alchemy-test"
import { uid } from "../../helpers/test-ids"

describe("identityFromSession", () => {
	it("uses the session user id and normalized display name", () => {
		expect(
			identityFromSession({
				user: { id: "user-1", name: "  Alice  " },
			}),
		).toEqual({
			userId: uid("user-1"),
			displayName: "Alice",
			image: null,
		})
	})

	it("carries the session profile image when present", () => {
		expect(
			identityFromSession({
				user: { id: "user-1", name: "Alice", image: "https://example.com/avatar.png" },
			}),
		).toEqual({
			userId: uid("user-1"),
			displayName: "Alice",
			image: "https://example.com/avatar.png",
		})
	})

	it("falls back when the session name is empty", () => {
		expect(
			identityFromSession({
				user: { id: "user-1", name: "   " },
			}),
		).toEqual({
			userId: uid("user-1"),
			displayName: "Player",
			image: null,
		})
	})
})

describe("identityFromGuest", () => {
	it("builds guest identity from cookie fields", () => {
		expect(identityFromGuest("guest-abc", "Guest1234")).toEqual({
			userId: uid("guest-abc"),
			displayName: "Guest1234",
			image: null,
		})
	})

	it("rejects empty or non-guest user ids", () => {
		expect(identityFromGuest("", "Guest")).toBeNull()
		expect(identityFromGuest("   ", "Guest")).toBeNull()
		expect(identityFromGuest("user-1", "Alice")).toBeNull()
	})

	it("defaults the display name to Guest", () => {
		expect(identityFromGuest("guest-abc", "")).toEqual({
			userId: uid("guest-abc"),
			displayName: "Guest",
			image: null,
		})
	})
})

describe("pickPlayerIdentity", () => {
	it("prefers the authenticated session over guest cookies", () => {
		expect(
			pickPlayerIdentity(
				{ user: { id: "user-1", name: "Alice" } },
				{ userId: uid("guest-abc"), displayName: "Guest1234", image: null },
			),
		).toEqual({
			userId: uid("user-1"),
			displayName: "Alice",
			image: null,
		})
	})

	it("returns guest identity when no session exists", () => {
		expect(
			pickPlayerIdentity(null, {
				userId: uid("guest-abc"),
				displayName: "Guest1234",
				image: null,
			}),
		).toEqual({
			userId: uid("guest-abc"),
			displayName: "Guest1234",
			image: null,
		})
	})

	it("returns null when neither session nor guest identity is available", () => {
		expect(pickPlayerIdentity(null, null)).toBeNull()
		expect(
			pickPlayerIdentity(undefined, {
				userId: uid("   "),
				displayName: "Guest",
				image: null,
			}),
		).toBeNull()
	})
})
