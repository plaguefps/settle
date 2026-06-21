import { describe, expect, test } from "bun:test"
import { authDynamicBaseURL } from "@/shared/auth/auth-origin"

describe("authDynamicBaseURL", () => {
	test("derives allowed hosts from the configured local URL", () => {
		expect(authDynamicBaseURL("http://localhost:3000")).toEqual({
			allowedHosts: ["localhost:3000", "localhost"],
			protocol: "http",
			fallback: "http://localhost:3000",
		})
	})

	test("derives allowed hosts from the configured production URL", () => {
		expect(authDynamicBaseURL("https://settle.example.com/")).toEqual({
			allowedHosts: ["settle.example.com"],
			protocol: "https",
			fallback: "https://settle.example.com",
		})
	})
})
