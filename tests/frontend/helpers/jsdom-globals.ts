import { JSDOM } from "jsdom"
import { afterAll, beforeAll } from "../../alchemy-test"

let dom: JSDOM | null = null

const savedGlobals = {
	window: globalThis.window,
	document: globalThis.document,
	navigator: globalThis.navigator,
	localStorage: globalThis.localStorage,
	HTMLElement: globalThis.HTMLElement,
	Element: globalThis.Element,
	Node: globalThis.Node,
	MutationObserver: globalThis.MutationObserver,
}

/** Install shared jsdom globals for frontend hook/component tests. */
export function setupJsdomGlobals(): void {
	beforeAll(() => {
		dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
			url: "http://localhost",
		})
		const { window } = dom

		globalThis.window = window as unknown as Window & typeof globalThis
		globalThis.document = window.document
		globalThis.navigator = window.navigator
		globalThis.localStorage = window.localStorage
		globalThis.HTMLElement = window.HTMLElement
		globalThis.Element = window.Element
		globalThis.Node = window.Node
		globalThis.MutationObserver = window.MutationObserver
	})

	afterAll(() => {
		globalThis.window = savedGlobals.window
		globalThis.document = savedGlobals.document
		globalThis.navigator = savedGlobals.navigator
		globalThis.localStorage = savedGlobals.localStorage
		globalThis.HTMLElement = savedGlobals.HTMLElement
		globalThis.Element = savedGlobals.Element
		globalThis.Node = savedGlobals.Node
		globalThis.MutationObserver = savedGlobals.MutationObserver
		dom?.window.close()
		dom = null
	})
}
