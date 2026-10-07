import { describe, expect } from "bun:test"
import { authDynamicBaseURL, parseAllowedHosts } from "@/shared/auth/auth-origin"
import { test } from "../../alchemy-test"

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

	test("merges extra allowed hosts for preview deployments", () => {
		expect(
			authDynamicBaseURL("https://settle.example.com", ["*.workers.dev", "settle.example.com"]),
		).toEqual({
			allowedHosts: ["*.workers.dev", "settle.example.com"],
			protocol: "https",
			fallback: "https://settle.example.com",
		})
	})
})

describe("parseAllowedHosts", () => {
	test("splits and trims a comma-separated list", () => {
		expect(parseAllowedHosts(" *.workers.dev , settle.example.com ")).toEqual([
			"*.workers.dev",
			"settle.example.com",
		])
	})

	test("returns an empty list for missing values", () => {
		expect(parseAllowedHosts(undefined)).toEqual([])
		expect(parseAllowedHosts("")).toEqual([])
	})
})
