import { describe, expect } from "bun:test"
import { shouldRedirectAuthSessionGate } from "@/shared/auth/auth-session-gate"
import { test } from "../../alchemy-test"

describe("shouldRedirectAuthSessionGate", () => {
	test("does not redirect while the session is pending", () => {
		expect(shouldRedirectAuthSessionGate(true, false, "require-session")).toBe(false)
		expect(shouldRedirectAuthSessionGate(true, true, "require-guest")).toBe(false)
	})

	test("redirects guests away from session-only routes", () => {
		expect(shouldRedirectAuthSessionGate(false, false, "require-session")).toBe(true)
		expect(shouldRedirectAuthSessionGate(false, true, "require-session")).toBe(false)
	})

	test("redirects signed-in users away from guest-only routes", () => {
		expect(shouldRedirectAuthSessionGate(false, true, "require-guest")).toBe(true)
		expect(shouldRedirectAuthSessionGate(false, false, "require-guest")).toBe(false)
	})
})
