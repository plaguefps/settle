import type { AppModel } from "../../src/app/root"
import type { Locator as Locate } from "effect/ui/testing"
import { Array, Effect, Option, Predicate, String as Str } from "effect"
import { HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { AppNoDeps } from "../../src/app/application"
import { Message } from "../../src/app/message"
import { standardSound } from "../../src/audio/settings"
import { FlyCard } from "../../src/components/table/flights"
import { standardScale } from "../../src/display/settings"
import { code, origin } from "../fixtures/room-fixture"

type App = typeof AppNoDeps

/** A scene of the whole page, as one tab shows it. */
export type Tab = HtmlScene.Steps<App>

type SceneOfInput = {
	readonly model: AppModel
	readonly steps: (tab: Tab) => Tab
}

/**
 * Runs `steps` on the page, starting from `model`. The scene's
 * end check runs once `steps` returns: nothing may be left pending or
 * unacknowledged.
 */
export const sceneOf = ({ model, steps }: SceneOfInput) =>
	Effect.gen(function* () {
		const tab = yield* HtmlScene.make(AppNoDeps, {
			origin,
			code: Option.some(code),
			sound: standardSound,
			scale: standardScale,
			signInError: Option.none(),
		})

		steps(tab.given(model))
	}).pipe(Effect.scoped, Effect.runSync)

const tagOf = (node: Locate.Node) => Option.fromNullishOr(node.tag)

const attrOf = (node: Locate.Node, name: string) =>
	Option.flatMap(Option.fromNullishOr(node.attrs), attrs => Option.fromNullishOr(attrs[name]))

const childrenOf = (node: Locate.Node): ReadonlyArray<Locate.Node> =>
	Option.getOrElse(Option.fromNullishOr(node.children), Array.empty)

const isElement = (node: Locate.Node) => Option.isSome(tagOf(node))

type Test = (node: Locate.Node) => boolean

const simple =
	/^(?:(?<tag>[a-z][\w-]*)|#(?<id>[\w-]+)|\[(?<attr>[\w-]+)(?:(?<op>\^?=)"(?<value>[^"]*)")?\])/

const attrTest =
	(name: string, op: Option.Option<string>, value: string): Test =>
	node =>
		Option.exists(attrOf(node, name), actual =>
			Option.match(op, {
				onNone: () => true,
				onSome: kind => (kind === "=" ? actual === value : Str.startsWith(value)(actual)),
			}),
		)

/** The simple selector at the start of `rest`, with the length it took. */
const simpleAt = (source: string, rest: string): readonly [Test, number] => {
	const found = Option.getOrThrowWith(
		Str.match(simple)(rest),
		// A selector outside the subset is a mistake in the test.
		() => new Error(`Unsupported selector: ${source}`),
	)

	const group = (name: string) => Option.fromNullishOr(found.groups?.[name])

	const test = Option.match(group("tag"), {
		onSome:
			(tag): Test =>
			node =>
				Option.contains(tagOf(node), tag),
		onNone: () =>
			Option.match(group("id"), {
				onSome:
					(id): Test =>
					node =>
						Option.contains(attrOf(node, "id"), id),
				onNone: () =>
					attrTest(
						Option.getOrElse(group("attr"), () => ""),
						group("op"),
						Option.getOrElse(group("value"), () => ""),
					),
			}),
	})

	return [test, Array.getUnsafe(found, 0).length]
}

/** One compound selector, such as `button[id^="x"]`, as a test on a node. */
const compound = (source: string): Test => {
	const tests: Array<Test> = []

	for (let rest = source; rest.length > 0;) {
		const [test, taken] = simpleAt(source, rest)

		tests.push(test)
		rest = Str.slice(taken)(rest)
	}

	return node => isElement(node) && Array.every(tests, test => test(node))
}

const strictDescendants = (node: Locate.Node): ReadonlyArray<Locate.Node> =>
	Array.filter(Locator.elements(node), inner => inner !== node)

/**
 * The elements a CSS selector matches, in document order. It reads the subset
 * these tests use: tag names, `#id`, `[attr]`, `[attr="value"]`,
 * `[attr^="prefix"]`, and descendant combinators.
 */
export const css = (selector: string): Locate.Locator => {
	const parts = Array.map(
		Option.getOrElse(Str.match(/(?:[^\s"[]|\[[^\]]*\])+/g)(Str.trim(selector)), Array.empty),
		compound,
	)

	const under = (node: Locate.Node, remaining: ReadonlyArray<Test>): ReadonlyArray<Locate.Node> =>
		Option.match(Array.head(remaining), {
			onNone: () => [node],
			onSome: head =>
				Array.flatMap(
					Array.filter(strictDescendants(node), inner => head(inner)),
					(match: Locate.Node) => under(match, Array.drop(remaining, 1)),
				),
		})

	return Locator.make(`css "${selector}"`, root => {
		const found = new Set<Locate.Node>(under({ children: [root] }, parts))

		return Array.filter(Locator.elements(root), node => found.has(node))
	})
}

/** The cards in the air. */
export const flyingCards = css('[data-slot="flying-card"]')

/** Lands one of {@link flyingCards}: the element, its mount, and what it reports. */
export const landingOf = (card: Locate.Node) => {
	// The view names every card it flies.
	const id = Option.getOrThrow(attrOf(card, "data-flight-id"))

	return [
		css(`[data-flight-id="${id}"]`),
		FlyCard,
		Message.LandedCard({ id, flown: false }),
	] as const
}

/** Lands every card in the air, as the browser does once each has flown. */
export const landCards = (s: Tab): Tab =>
	Array.reduce(s.all(flyingCards), s, (tab, card) => tab.mounted(...landingOf(card)))

type RefKey = { readonly key: string }

/** The element the view gave `ref`, matched by key as a focus Command finds it. */
export const refOf = ({ key }: RefKey): Locate.Locator =>
	Locator.make(`ref "${key}"`, root =>
		Array.filter(
			Locator.elements(root),
			node => Predicate.hasProperty(node, "refKey") && node.refKey === key,
		),
	)

const directText = (node: Locate.Node) =>
	Array.flatMap(childrenOf(node), child =>
		isElement(child) ? [] : Option.toArray(Option.fromNullishOr(child.text)),
	)

/**
 * The innermost elements whose whole text is `target`, or that hold a text
 * node that is, or whose text `target` matches when it is a RegExp.
 */
export const text = (target: string | RegExp): Locate.Locator => {
	const matches = (node: Locate.Node) => {
		const whole = Locator.textOf(node)

		return Predicate.isString(target)
			? whole === target || Array.contains(directText(node), target)
			: new RegExp(target.source, target.flags).test(whole)
	}

	return Locator.make(`text ${String(target)}`, root =>
		Array.filter(
			Locator.elements(root),
			node => matches(node) && !Array.some(strictDescendants(node), matches),
		),
	)
}
