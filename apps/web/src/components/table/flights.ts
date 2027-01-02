import type { SeatId } from "@settle/game-engine"
import type { Html } from "effect/ui/html"
import { Array, Effect, Option, Schema } from "effect"
import { Mount } from "effect/ui"
import { type Flight, FlightCard, isAward, isDevelopment, Spot } from "../../app/events/flights"
import { Message } from "../../app/message"
import { type Screen } from "../../app/table/screen"
import { cn } from "../../lib/cn"
import { developmentCard, developmentFace } from "../hand/development-card"
import { glyph } from "../ui/glyph"
import { cardFace, handCard } from "../ui/styles"
import { flyingPlaque } from "./awards"
import { flightMillis, flightPath, type Pose, turning } from "./flight-path"

const find = (root: ParentNode, selector: string) =>
	Option.fromNullishOr(root.querySelector<HTMLElement>(selector))

const backsOf = (page: Document, seat: SeatId) => find(page, `#seat-${seat} [data-slot="backs"]`)

/** What a card lands on: a plaque's place, a pile of the bank, another player's fan of backs, or this hand's stack of its kind. */
const landingOf = (page: Document, spot: Spot, card: FlightCard) => {
	if (isAward(card))
		return Option.orElse(
			spot.kind === "seat" ? find(page, `#seat-${spot.seat} [data-race="${card}"]`) : Option.none(),
			() => find(page, `[data-slot="bank"] [data-race="${card}"]`),
		)

	switch (spot.kind) {
		case "hex":
			return Option.none()
		case "bank":
			return find(page, `[data-slot="bank"] [data-resource="${card}"]`)
		case "deck":
			return find(page, '[data-slot="bank"] [data-pile="development"]')
		case "seat":
			return Option.orElse(backsOf(page, spot.seat), () =>
				find(
					page,
					isDevelopment(card)
						? `[data-slot="development-cards"] [data-card="${card}"][data-fresh="true"] > *`
						: `[data-slot="resources"] [data-resource="${card}"] > *`,
				),
			)
	}
}

/** The side a card shows at a spot. Only its own player reads a hand, and nobody the pile. */
const sideAt = (page: Document, spot: Spot, card: FlightCard) =>
	!isAward(card) &&
	(spot.kind === "deck" || (spot.kind === "seat" && Option.isSome(backsOf(page, spot.seat))))
		? "back"
		: "face"

const middleOf = (element: Element) => {
	const { left, top, width, height } = element.getBoundingClientRect()

	return { x: left + width / 2, y: top + height / 2 }
}

/** A place in the window as the layer `node` flies in measures it, which is drawn to the page's scale. */
const withinLayer = (node: HTMLElement) => {
	const scale = Option.match(Option.fromNullishOr(node.parentElement), {
		onNone: () => 1,
		onSome: layer => layer.getBoundingClientRect().width / layer.offsetWidth,
	})

	return ({ x, y }: Pick<Pose, "x" | "y">) => ({ x: x / scale, y: y / scale })
}

/** How far an element is turned, with everything that holds it. */
const tiltOf = (element: Element) => {
	const { a, b } = new DOMMatrixReadOnly(getComputedStyle(element).transform)

	return (Math.atan2(b, a) * 180) / Math.PI
}

type PoseInput = { readonly spot: Spot; readonly card: FlightCard; readonly node: HTMLElement }

const poseOf = ({ spot, card, node }: PoseInput): Option.Option<Pose> => {
	const page = node.ownerDocument
	const within = withinLayer(node)

	// A plaque is one size everywhere, and lies straight.
	if (isAward(card))
		return Option.map(landingOf(page, spot, card), landing => ({
			...within(middleOf(landing)),
			scale: 1,
			tilt: 0,
		}))

	if (spot.kind === "hex")
		return Option.fromNullishOr(
			page.querySelector<SVGGElement>(`[data-slot="board-hex"][data-hex-id="${spot.hex}"]`),
		).pipe(
			// A tile's own zero is its middle.
			Option.flatMap(tile => Option.fromNullishOr(tile.getScreenCTM())),
			Option.map(({ e, f }) => ({ ...within({ x: e, y: f }), scale: 0.34, tilt: 0 })),
		)

	// A hand's last card of a kind takes its stack with it, so it leaves from the middle of the hand.
	const holder = Option.orElse(landingOf(page, spot, card), () => find(page, '[data-slot="hand"]'))

	return Option.map(holder, landing => {
		// It joins the top of the stack, or the middle of the fan.
		const place = Option.getOrElse(
			Array.last(Array.fromIterable(landing.querySelectorAll('[data-slot="card"]'))),
			() => landing,
		)

		const drawn = find(landing, '[data-slot="card"], i')

		return {
			...within(middleOf(place)),
			scale: Option.match(drawn, {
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
const absorb = (landing: HTMLElement, card: FlightCard) => {
	const count = isDevelopment(card)
		? '[data-slot="development"]'
		: '[data-slot="count"], [data-slot="cards"]'

	swell(landing, 1.08)
	Option.map(find(landing, count), count => swell(count, 1.4))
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
	{
		args: {
			id: Schema.String,
			card: FlightCard,
			from: Spot,
			to: Spot,
			wait: Schema.Int,
			faceDown: Schema.Boolean,
		},
	},
	(node: HTMLElement, { id, card, from, to, wait, faceDown }) =>
		Effect.gen(function* () {
			const page = node.ownerDocument

			if (!isWatched(page)) return false
			// A plaque lies in sight where it was until it leaves, for nothing else lies there.
			const delay = isAward(card) ? wait : 0

			yield* Effect.sleep(wait - delay)
			const landing = landingOf(page, to, card)

			const ends = Option.all({
				from: poseOf({ spot: from, card, node }),
				to: poseOf({ spot: to, card, node }),
			})

			if (Option.isNone(ends)) return false

			const timing = { duration: flightMillis, delay, fill: "both" } as const

			const flight = yield* Effect.acquireRelease(
				Effect.sync(() =>
					node.animate([...flightPath({ ...ends.value, emerges: from.kind === "hex" })], timing),
				),
				animation => Effect.sync(() => animation.cancel()),
			)

			// The faces turn inside the card that flies: fading an element flattens what it holds.
			Option.map(find(node, '[data-slot="faces"]'), faces =>
				faces.animate(
					[
						...turning({
							from: sideAt(page, from, card),
							to: sideAt(page, to, card),
							over: faceDown ? "back" : "face",
						}),
					],
					timing,
				),
			)

			yield* Effect.tryPromise(() => flight.finished).pipe(
				// A tab put away mid-flight stops its animations. The card still lands.
				Effect.timeout(delay + flightMillis * 2),
				Effect.ignore,
			)
			Option.map(landing, element => absorb(element, card))

			return true
		}).pipe(
			Effect.scoped,
			Effect.map(flown => Message.LandedCard({ id, flown })),
		),
)

const sizeOf = (card: FlightCard) =>
	isAward(card) ? cn("h-8 w-34.5 phone:h-7 phone:w-25") : handCard

const side = cn(
	"absolute inset-0 grid place-items-center rounded-xl border-5 border-white shadow-card backface-hidden laptop:border-4 phone:rounded-lg phone:border-3",
)

/** The face a card turns up, or its back again where this seat may not know it. */
const faceOf = (h: Html.H<Message>, card: FlightCard) => {
	if (card === "unknown") return h.span.class(cn(side, "bg-back"))

	if (card === "unknown-development") return h.span.class(cn(side, "dev-back"))

	if (isAward(card)) return flyingPlaque({ card, h })

	if (isDevelopment(card))
		return h.span
			.class(cn(developmentCard({ playable: false }), "absolute inset-0 backface-hidden"))
			.children(...developmentFace({ card, count: 1, fresh: true, h }))

	return h.span
		.class(cn(cardFace({ resource: card }), side))
		.children(h.span.class(cn("size-16 laptop:size-12 phone:size-11")).children(glyph(h, card)))
}

const flyingCard = (h: Html.H<Message>, { id, card, from, to, wait, faceDown }: Flight) =>
	h.div
		.key(id)
		.attrs({ "data-slot": "flying-card", "data-flight-id": id })
		.class(cn(sizeOf(card), "absolute top-0 left-0 opacity-0 will-change-transform"))
		.onMount(FlyCard({ id, card, from, to, wait, faceDown }))
		.children(
			h.div
				.attr("data-slot", "faces")
				.class(cn("absolute inset-0 transform-3d"))
				.children(
					faceOf(h, card),
					h.span.class(cn(side, "rotate-y-180", isDevelopment(card) ? "dev-back" : "bg-back")),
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
