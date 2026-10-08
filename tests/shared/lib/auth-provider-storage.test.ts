import { describe, expect } from "bun:test"
import { JSDOM } from "jsdom"
import {
	clearPendingAuthProvider,
	commitPendingAuthProvider,
	clearOAuthAttempt,
	getLastAuthProvider,
	LAST_AUTH_PROVIDER_CHANGED_EVENT,
	setLastAuthProvider,
	setPendingAuthProvider,
	shouldCommitPendingProviderAfterSessionSettled,
} from "@/shared/lib/auth-provider-storage"
import { afterEach, beforeEach, test } from "../../alchemy-test"

describe("auth-provider-storage", () => {
	let dom: JSDOM

	beforeEach(() => {
		dom = new JSDOM("<!doctype html><html><body></body></html>", {
			url: "http://localhost:3000",
		})
		globalThis.localStorage = dom.window.localStorage
		globalThis.sessionStorage = dom.window.sessionStorage
		globalThis.window = dom.window as unknown as Window & typeof globalThis
	})

	afterEach(() => {
		dom.window.localStorage.clear()
		dom.window.sessionStorage.clear()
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

	test("commits a pending provider after OAuth succeeds", () => {
		setPendingAuthProvider("google")
		commitPendingAuthProvider()

		expect(getLastAuthProvider()).toBe("google")
		expect(sessionStorage.getItem("settle-pending-auth-provider")).toBeNull()
	})

	test("clears pending provider without committing last-used", () => {
		setPendingAuthProvider("discord")
		clearPendingAuthProvider()

		expect(getLastAuthProvider()).toBeNull()
		expect(sessionStorage.getItem("settle-pending-auth-provider")).toBeNull()
	})

	test("ignores expired pending provider on commit", () => {
		sessionStorage.setItem(
			"settle-pending-auth-provider",
			JSON.stringify({ provider: "google", expiresAt: Date.now() - 1 }),
		)

		commitPendingAuthProvider()

		expect(getLastAuthProvider()).toBeNull()
		expect(sessionStorage.getItem("settle-pending-auth-provider")).toBeNull()
	})

	test("dispatches a change event when last-used provider is set", () => {
		let eventCount = 0
		const onChanged = () => {
			eventCount += 1
		}

		dom.window.addEventListener(LAST_AUTH_PROVIDER_CHANGED_EVENT, onChanged)
		setLastAuthProvider("discord")
		dom.window.removeEventListener(LAST_AUTH_PROVIDER_CHANGED_EVENT, onChanged)

		expect(eventCount).toBe(1)
	})

	test("shouldCommitPendingProviderAfterSessionSettled handles settled session transitions", () => {
		const session = { user: { id: "user-1" } }

		expect(shouldCommitPendingProviderAfterSessionSettled(undefined, session)).toBe(false)
		expect(shouldCommitPendingProviderAfterSessionSettled(null, session)).toBe(false)
		expect(shouldCommitPendingProviderAfterSessionSettled(session, session)).toBe(false)

		setPendingAuthProvider("google")
		expect(shouldCommitPendingProviderAfterSessionSettled(undefined, session)).toBe(true)
		expect(shouldCommitPendingProviderAfterSessionSettled(null, session)).toBe(true)
		clearOAuthAttempt()
	})
})
