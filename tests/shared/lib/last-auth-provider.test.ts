import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { JSDOM } from "jsdom"
import { getLastAuthProvider, setLastAuthProvider } from "@/shared/lib/last-auth-provider"

describe("last-auth-provider", () => {
	let dom: JSDOM

	beforeEach(() => {
		dom = new JSDOM("<!doctype html><html><body></body></html>", {
			url: "http://localhost:3000",
		})
		globalThis.localStorage = dom.window.localStorage
	})

	afterEach(() => {
		dom.window.localStorage.clear()
	})

	test("returns null when nothing is stored", () => {
		expect(getLastAuthProvider()).toBeNull()
	})

	test("stores and retrieves a valid provider", () => {
		setLastAuthProvider("google")
		expect(getLastAuthProvider()).toBe("google")

		setLastAuthProvider("discord")
		expect(getLastAuthProvider()).toBe("discord")
	})

	test("ignores invalid stored values", () => {
		localStorage.setItem("settle-last-auth-provider", "github")
		expect(getLastAuthProvider()).toBeNull()
	})
})
