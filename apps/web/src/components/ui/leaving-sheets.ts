import { Array, Effect, Layer, Option } from "effect"

const sheet = "[data-sheet]"

/** Down past the edge by its own height and its shadow's. */
const goesDown = [{ transform: "none" }, { transform: "translateY(calc(100% + 16px))" }]

/** The curve it came on would have it out of sight in a third of the time, which looks like no slide at all. */
const timing = { duration: 280, easing: "cubic-bezier(0.4, 0, 0.6, 1)" }

/** Only a phone has sheets. A larger window lays the same mats on the table. */
const slides = "(width <= 960px) and (prefers-reduced-motion: no-preference)"

/** A picture of a sheet: nothing in it can be pressed, focused, read out or found by its id. */
const pictureOf = (left: HTMLElement) => {
	const picture = left.cloneNode(true)

	// A clone of an element is one too, which the DOM's types leave open.
	if (!(picture instanceof HTMLElement)) return Array.empty<HTMLElement>()

	for (const part of [picture, ...picture.querySelectorAll("*")])
		for (const name of ["id", "data-slot", "data-sheet"]) part.removeAttribute(name)

	picture.inert = true
	picture.setAttribute("aria-hidden", "true")
	// Under the sheet that takes its place, if one does.
	picture.style.zIndex = "9"
	picture.style.animation = "none"

	return [picture]
}

const slideAway = (page: Document, left: HTMLElement) => {
	for (const table of page.querySelectorAll("main"))
		for (const picture of pictureOf(left)) {
			const gone = () => {
				picture.remove()
			}

			table.append(picture)
			const slide = picture.animate(goesDown, timing)

			slide.pause()
			slide.finished.then(gone, gone)
			// Taking the sheet away redraws the table, and a phone would spend the slide on that one frame.
			window.requestAnimationFrame(() => {
				window.requestAnimationFrame(() => {
					slide.play()
				})
			})
		}
}

/**
 * Slides a sheet back under the edge when the table takes it away. The view drops a sheet at once,
 * whether it was answered or its time ran out, so what slides is a picture of it. Nothing waits for
 * it, and the controls it lay over work again from the start.
 */
export const leavingSheetsLayer = (page: Document) =>
	Layer.effectDiscard(
		Effect.acquireRelease(
			Effect.sync(() => {
				const watch = new MutationObserver(changes => {
					if (page.hidden || !window.matchMedia(slides).matches) return

					for (const { removedNodes } of changes)
						for (const node of removedNodes) {
							// A sheet that only moved is still in the page.
							if (!(node instanceof HTMLElement) || node.isConnected) continue

							const left = node.matches(sheet)
								? Option.some(node)
								: Option.fromNullishOr(node.querySelector<HTMLElement>(sheet))

							Option.map(left, left => slideAway(page, left))
						}
				})

				watch.observe(page.body, { childList: true, subtree: true })

				return watch
			}),
			watch =>
				Effect.sync(() => {
					watch.disconnect()
				}),
		),
	)
