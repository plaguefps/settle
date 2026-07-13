import { describe, expect, it } from "bun:test"
import { GUEST_TOKEN_COOKIE, getGuestIdentityFromRequest } from "@/shared/lib/guest-identity"
import { mintGuestIdentity, signGuestToken, verifyGuestToken } from "@/shared/lib/guest-token"

const SECRET = "test-guest-secret"

describe("guest tokens", () => {
	it("round-trips a minted guest identity", async () => {
		const identity = mintGuestIdentity()
		expect(identity.userId.startsWith("guest-")).toBe(true)

		const token = await signGuestToken(identity, SECRET)
		await expect(verifyGuestToken(token, SECRET)).resolves.toEqual(identity)
	})

	it("rejects forged tokens", async () => {
		const identity = mintGuestIdentity()
		const token = await signGuestToken(identity, SECRET)
		const forged = `${token.slice(0, -4)}aaaa`
		await expect(verifyGuestToken(forged, SECRET)).resolves.toBeNull()
		await expect(verifyGuestToken(token, "other-secret")).resolves.toBeNull()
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

		await expect(getGuestIdentityFromRequest(request, SECRET)).resolves.toEqual(identity)
	})

	it("ignores unsigned legacy guest cookies", async () => {
		const request = new Request("https://example.com/", {
			headers: {
				cookie: "settle-guest-id=guest-abc; settle-guest-name=Guest1234",
			},
		})

		await expect(getGuestIdentityFromRequest(request, SECRET)).resolves.toBeNull()
	})

	it("returns null when the guest cookie is missing", async () => {
		const request = new Request("https://example.com/")
		await expect(getGuestIdentityFromRequest(request, SECRET)).resolves.toBeNull()
	})
})
