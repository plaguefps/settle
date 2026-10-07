import { describe, expect } from "bun:test"
import { GUEST_TOKEN_COOKIE, getGuestIdentityFromRequest } from "@/shared/lib/guest-identity"
import { mintGuestIdentity, signGuestToken, verifyGuestToken } from "@/shared/lib/guest-token"
import { it } from "../../alchemy-test"

const SECRET = "test-guest-secret"

describe("guest tokens", () => {
	it("round-trips a minted guest identity", async () => {
		const identity = mintGuestIdentity()
		expect(identity.userId.startsWith("guest-")).toBe(true)

		const token = await signGuestToken(identity, SECRET)
		expect(await verifyGuestToken(token, SECRET)).toEqual(identity)
	})

	it("rejects forged tokens", async () => {
		const identity = mintGuestIdentity()
		const token = await signGuestToken(identity, SECRET)
		const forged = `${token.slice(0, -4)}aaaa`
		expect(await verifyGuestToken(forged, SECRET)).toBeNull()
		expect(await verifyGuestToken(token, "other-secret")).toBeNull()
	})
})

describe("getGuestIdentityFromRequest", () => {
	it("reads a signed guest identity from the request cookie", async () => {
		const identity = mintGuestIdentity()
		const token = await signGuestToken(identity, SECRET)
		const request = new Request("https://example.com/", {
			headers: {
				cookie: `${GUEST_TOKEN_COOKIE}=${encodeURIComponent(token)}`,
			},
		})

		expect(await getGuestIdentityFromRequest(request, SECRET)).toEqual(identity)
	})

	it("ignores unsigned legacy guest cookies", async () => {
		const request = new Request("https://example.com/", {
			headers: {
				cookie: "settle-guest-id=guest-abc; settle-guest-name=Guest1234",
			},
		})

		expect(await getGuestIdentityFromRequest(request, SECRET)).toBeNull()
	})

	it("returns null when the guest cookie is missing", async () => {
		const request = new Request("https://example.com/")
		expect(await getGuestIdentityFromRequest(request, SECRET)).toBeNull()
	})
})
