import type { Html } from "effect/ui/html"
import { Resource } from "@settle/game-model"
import { Array, Effect, Option, Schema } from "effect"
import { Mount } from "effect/ui"
import { type Flight, Spot } from "../../app/events/flights"
import { Message } from "../../app/message"
import { type Screen } from "../../app/table/screen"
import { cn } from "../../lib/cn"
import { glyph } from "../ui/glyph"
import { cardFace } from "../ui/styles"
import { flightMillis, flightPath, type Pose, turnOver } from "./flight-path"

const find = (root: ParentNode, selector: string) =>
	Option.fromNullishOr(root.querySelector<HTMLElement>(selector))

/** What a card lands on: another player's fan of backs, or this hand's stack of its kind. */
const landingOf = (page: Document, spot: Spot, card: Resource) =>
	spot.kind === "hex"
		? Option.none()
		: Option.orElse(find(page, `#seat-${spot.seat} [data-slot="backs"]`), () =>
				find(page, `[data-slot="resources"] [data-resource="${card}"] > *`),
			)

const middleOf = (element: Element) => {
	const { left, top, width, height } = element.getBoundingClientRect()

	return { x: left + width / 2, y: top + height / 2 }
}

/** How far an element is turned, with everything that holds it. */
const tiltOf = (element: Element) => {
	const { a, b } = new DOMMatrixReadOnly(getComputedStyle(element).transform)

	return (Math.atan2(b, a) * 180) / Math.PI
}

type PoseInput = { readonly spot: Spot; readonly card: Resource; readonly node: HTMLElement }

const poseOf = ({ spot, card, node }: PoseInput): Option.Option<Pose> => {
	const page = node.ownerDocument

	if (spot.kind === "hex")
		return Option.fromNullishOr(
			page.querySelector<SVGGElement>(`[data-slot="board-hex"][data-hex-id="${spot.hex}"]`),
		).pipe(
			// A tile's own zero is its middle.
			Option.flatMap(tile => Option.fromNullishOr(tile.getScreenCTM())),
			Option.map(({ e, f }) => ({ x: e, y: f, scale: 0.34, tilt: 0 })),
		)

	return Option.map(landingOf(page, spot, card), landing => {
		// It joins the top of the stack, or the middle of the fan.
		const place = Option.getOrElse(
			Array.last(Array.fromIterable(landing.querySelectorAll('[data-slot="card"]'))),
			() => landing,
		)

		const back = find(landing, "i")

		return {
			...middleOf(place),
			scale: Option.match(back, {
				onNone: () => 1,
				onSome: ({ offsetWidth }) => offsetWidth / node.offsetWidth,
			}),
			tilt: Option.match(Option.fromNullishOr(landing.closest("li")), {
				onNone: () => 0,
				onSome: tiltOf,
			}),
		}
	})
}

const absorbId = "absorb"

/** Grows `element` for a moment and lets it settle, from whatever size an earlier card left it at. */
const swell = (element: HTMLElement, peak: number) => {
	const { scale } = getComputedStyle(element)

	for (const animation of element.getAnimations()) if (animation.id === absorbId) animation.cancel()

	element.animate(
		[
			{ scale: scale === "none" ? "1" : scale, filter: "brightness(1)" },
			{ scale: String(peak), filter: "brightness(1.18)", offset: 0.28 },
			{ scale: "1", filter: "brightness(1)" },
		],
		{ id: absorbId, duration: 320, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
	)
}

/** The hand takes the card in: the stack swells as if it had swallowed it, and its count jumps. */
const absorb = (landing: HTMLElement) => {
	swell(landing, 1.08)
	Option.map(find(landing, '[data-slot="count"], [data-slot="cards"]'), count => swell(count, 1.4))
}

/** Whether a card should be shown on its way at all, or only be where it ends. */
const isWatched = ({ hidden, defaultView }: Document) =>
	!hidden &&
	!Option.exists(
		Option.fromNullishOr(defaultView),
		view => view.matchMedia("(prefers-reduced-motion: reduce)").matches,
	)

/**
 * Flies one card and reports that it landed. It measures both ends as it leaves, when the hand has
 * made room for it. A card nobody would see fly, or with nowhere to fly, lands at once.
 */
export const FlyCard = Mount.make(
	"FlyCard",
	{ args: { id: Schema.String, card: Resource, from: Spot, to: Spot, wait: Schema.Int } },
	(node: HTMLElement, { id, card, from, to, wait }) =>
		Effect.gen(function* () {
			const page = node.ownerDocument

			if (!isWatched(page)) return
			yield* Effect.sleep(wait)
			const landing = landingOf(page, to, card)

			const ends = Option.all({
				from: poseOf({ spot: from, card, node }),
				to: poseOf({ spot: to, card, node }),
			})

			if (Option.isNone(ends)) return

			const timing = { duration: flightMillis, fill: "both" } as const

			const flight = yield* Effect.acquireRelease(
				Effect.sync(() => node.animate([...flightPath(ends.value)], timing)),
				animation => Effect.sync(() => animation.cancel()),
			)

			if (Option.exists(landing, item => item.matches('[data-slot="backs"]')))
				// The faces turn inside the card that flies: fading an element flattens what it holds.
				Option.map(find(node, '[data-slot="faces"]'), faces => faces.animate([...turnOver], timing))

			yield* Effect.tryPromise(() => flight.finished).pipe(
				// A tab put away mid-flight stops its animations. The card still lands.
				Effect.timeout(flightMillis * 2),
				Effect.ignore,
			)
			Option.map(landing, absorb)
		}).pipe(Effect.scoped, Effect.as(Message.LandedCard({ id }))),
)

const size = cn("h-28 w-19.5 laptop:h-23 laptop:w-15 phone:h-20.5 phone:w-13.5")

const side = cn(
	"absolute inset-0 grid place-items-center rounded-xl border-5 border-white shadow-card backface-hidden laptop:border-4 phone:rounded-lg phone:border-3",
)

const flyingCard = (h: Html.H<Message>, { id, card, from, to, wait }: Flight) =>
	h.div
		.key(id)
		.attrs({ "data-slot": "flying-card", "data-flight-id": id })
		.class(cn(size, "absolute top-0 left-0 opacity-0 will-change-transform"))
		.onMount(FlyCard({ id, card, from, to, wait }))
		.children(
			h.div
				.attr("data-slot", "faces")
				.class(cn("absolute inset-0 transform-3d"))
				.children(
					h.span
						.class(cn(cardFace({ resource: card }), side))
						.children(
							h.span.class(cn("size-16 laptop:size-12 phone:size-11")).children(glyph(h, card)),
						),
					h.span.class(cn(side, "rotate-y-180 bg-back")),
				),
		)

type FlyingCardsInput = { readonly screen: Screen; readonly h: Html.H<Message> }

/** The cards in the air, over the whole table. The log says where they went, so a screen reader skips them. */
export const flyingCards = ({ screen, h }: FlyingCardsInput) =>
	h.div
		.attr("aria-hidden", "true")
		.attr("data-slot", "flights")
		.class(cn("pointer-events-none fixed inset-0 z-20 overflow-hidden"))
		.children(...Array.map(screen.ui.flights, flight => flyingCard(h, flight)))
