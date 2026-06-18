import { describe, expect, it } from "bun:test"
import { getGuestIdentityFromRequest } from "@/shared/lib/guest-identity"
import { asUserId } from "../../helpers/test-ids"

describe("getGuestIdentityFromRequest", () => {
	it("reads guest identity from request cookies", () => {
		const request = new Request("https://example.com/", {
			headers: {
				cookie: "settle-guest-id=guest-abc; settle-guest-name=Guest1234",
			},
		})

		expect(getGuestIdentityFromRequest(request)).toEqual({
			userId: asUserId("guest-abc"),
			displayName: "Guest1234",
			image: null,
		})
	})

	it("returns null when the guest id cookie is missing", () => {
		const request = new Request("https://example.com/", {
			headers: {
				cookie: "settle-guest-name=Guest1234",
			},
		})

		expect(getGuestIdentityFromRequest(request)).toBeNull()
	})

	it("returns null when the guest id cookie is empty", () => {
		const request = new Request("https://example.com/", {
			headers: {
				cookie: "settle-guest-id=; settle-guest-name=Guest1234",
			},
		})

		expect(getGuestIdentityFromRequest(request)).toBeNull()
	})

	it("defaults the display name when the name cookie is missing", () => {
		const request = new Request("https://example.com/", {
			headers: {
				cookie: "settle-guest-id=guest-abc",
			},
		})

		expect(getGuestIdentityFromRequest(request)).toEqual({
			userId: asUserId("guest-abc"),
			displayName: "Guest",
			image: null,
		})
	})
})
