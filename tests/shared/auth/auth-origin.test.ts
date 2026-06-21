import { describe, expect, test } from "bun:test"
import { authDynamicBaseURL } from "@/shared/auth/auth-origin"

describe("authDynamicBaseURL", () => {
	test("allows local dev hosts and uses the configured URL as fallback", () => {
		expect(authDynamicBaseURL("http://localhost:3000")).toEqual({
			allowedHosts: [
				"localhost:*",
				"127.0.0.1:*",
				"*.trycloudflare.com",
				"localhost:3000",
				"localhost",
			],
			protocol: "http",
			fallback: "http://localhost:3000",
		})
	})

	test("uses https protocol for production URLs", () => {
		expect(authDynamicBaseURL("https://settle.example.com/")).toEqual({
			allowedHosts: ["localhost:*", "127.0.0.1:*", "*.trycloudflare.com", "settle.example.com"],
			protocol: "https",
			fallback: "https://settle.example.com",
		})
	})
})
