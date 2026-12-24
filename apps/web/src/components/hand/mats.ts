import type { Html } from "effect/ui/html"
import {
	type DevelopmentCard,
	type PlayDevelopmentAttempt,
	type PlayerView,
} from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option } from "effect"
import { Message } from "../../app/message"
import { DiscardHand, VictimButton } from "../../app/refs"
import { cn } from "../../lib/cn"
import { developmentWords, formatCount, seatColors, seatName } from "../../lib/wording"
import { developmentPicture, glyph } from "../ui/glyph"
import { Prompt, sheetView } from "../ui/sheet"
import {
	addClass,
	addFace,
	lessClass,
	rightClickable,
	stepper,
	stepperClass,
	stepRow,
} from "../ui/stepper"
import { button, cardFace, dot, focusRing, held, mat, matActions, matTitle } from "../ui/styles"
import { type CardChoice } from "./card-choice"
import { DiscardDraft } from "./discard-draft"

/** The card choice's parts, as the picker draws them. */
export type Choice = Parameters<Parameters<typeof CardChoice>[1]["view"]>[0]

type PromptInput = {
	readonly view: PlayerView
	readonly busy: boolean
	/** Whether something else this seat opened lies in its place. */
	readonly aside: boolean
	readonly h: Html.H<Message>
}

/** Whom to rob, once the robber stands by more than one player. */
export const victimMat = ({ view, busy, aside, h }: PromptInput) =>
	Prompt(h, {
		key: "victims",
		props: { id: "victims", asks: view.turn.kind === "choosing-victim" && !aside, view, busy },
		view: sheet =>
			sheetView({
				sheet,
				frame: Option.none(),
				surface: h.div.attr("data-slot", "victims").class(mat),
				h,
				children: Option.match(sheet.asked, {
					onNone: () => [],
					onSome: ({ view: { turn, seats }, busy }) =>
						turn.kind === "choosing-victim"
							? [
									sheet.title(h.h2.class(matTitle)).children("Take a card from"),
									h.div.class(matActions).children(
										...Array.map(turn.choices, (attempt, index) =>
											h.button
												.key(attempt.victim)
												.ref(VictimButton.at(index))
												.id(`victim-${index}`)
												.attr("type", "button")
												.class(button())
												.disabled(busy)
												.on("click", Message.AttemptedTurn({ attempt }))
												.children(
													h.span
														.class(dot({ color: seatColors[attempt.victim] }))
														.attr("aria-hidden", "true"),
													Option.match(
														Array.findFirst(seats, ({ id }) => id === attempt.victim),
														{
															onNone: () => seatName(attempt.victim),
															onSome: ({ handCount }) =>
																`${seatName(attempt.victim)}, ${formatCount("card")(handCount)}`,
														},
													),
												),
										),
									),
								]
							: [],
				}),
			}),
	})

type DiscardInput = Pick<PromptInput, "view" | "busy" | "h">

/** The cards to put back, one stepper each, and the button that puts them back. */
const discardCards = ({ view: { turn, own }, busy, h }: DiscardInput) => {
	if (turn.kind !== "discarding") return []

	const { expected, required } = turn
	const { hand } = own

	return [
		DiscardDraft(h, {
			// Another seat's discard leaves this seat's token unchanged, so its picks stay.
			key: `${expected.generation}:${expected.revision}:${expected.seat}`,
			props: { expected, required, hand, busy },
			onEmit: { Submitted: ({ attempt }) => Message.AttemptedTurn({ attempt }) },
			view: draft =>
				h.div.class(cn("contents")).children(
					h.div.class(stepRow).children(
						...Array.map(held(hand), resource => {
							const count = draft.picked[resource]

							return draft.kind(h.div.key(resource).class(stepperClass), resource).children(
								...stepper({
									count,
									add: draft
										.pick(
											h.button
												.id(`discard-${resource}`)
												.attr("type", "button")
												.class(addClass({ resource, count })),
											resource,
										)
										.children(...addFace({ resource, note: `of ${hand[resource]}`, left: 0, h })),
									less: draft
										.keep(
											h.button
												.id(`keep-${resource}`)
												.attr("type", "button")
												.attr("aria-label", `Keep one ${resource}`)
												.class(lessClass),
											resource,
										)
										.children("−"),
									h,
								}),
							)
						}),
					),
					h.div.class(matActions).children(
						draft
							.submit(
								h.button
									.id("discard-cards")
									.attr("type", "button")
									.class(button({ tone: "main" })),
							)
							.children(`Discard ${draft.total} of ${required}`),
					),
				),
		}),
	]
}

/** A seven with too many cards: which ones go back to the bank. */
export const discardMat = ({ view, busy, aside, h }: PromptInput) =>
	Prompt(h, {
		key: "discard",
		props: { id: "discard-hand", asks: view.turn.kind === "discarding" && !aside, view, busy },
		view: sheet =>
			sheetView({
				sheet,
				frame: Option.none(),
				surface: h.div.ref(DiscardHand).class(cn(mat, focusRing)),
				h,
				children: Option.match(sheet.asked, {
					onNone: () => [],
					onSome: ({ view, busy }) =>
						view.turn.kind === "discarding"
							? [
									sheet
										.title(h.h2.class(matTitle))
										.children(`A seven! Put ${formatCount("card")(view.turn.required)} back`),
									...discardCards({ view, busy, h }),
								]
							: [],
				}),
			}),
	})

/** The first play of a kind of card, if this seat may play one now. */
export const playOf = (card: DevelopmentCard) => (plays: ReadonlyArray<PlayDevelopmentAttempt>) =>
	Array.findFirst(plays, play => play.kind === `play-${card}`)

type HeldCard = Option.Option.Value<Choice["reading"]>

/** Why a card has no button, when it is one that is played. */
const restingNote = ({ card, fresh }: HeldCard, turn: string) => {
	if (card === "victory-point" || turn === "none") return Option.none()

	if (fresh) return Option.some("You bought it this turn, so it can be played from your next one.")

	return Option.some(
		turn === "actions" || turn === "awaiting-roll"
			? "You can't play it now. You may play one card each turn."
			: "You can play it on your turn.",
	)
}

type CardMatInput = { readonly choice: Choice; readonly h: Html.H<Message> }

const readingWords = ({
	choice,
	drawn: { on, held },
	h,
}: CardMatInput & { readonly drawn: Option.Option.Value<Choice["drawnReading"]> }) => {
	const { card, fresh } = held
	const { name, rule } = developmentWords[card]
	const play = fresh ? Option.none() : playOf(card)(on.plays)
	const { reader } = choice

	return [
		h.span
			.class(
				cn(
					"block h-34 w-28 flex-none overflow-hidden rounded-xl border-5 border-white shadow-card phone:h-27 phone:w-22 phone:border-4",
				),
			)
			.children(developmentPicture(h, card)),
		h.div.class(cn("grid w-64 justify-items-start gap-2 phone:w-auto phone:max-w-56")).children(
			reader.title(h.h2.class(cn("text-20 leading-none font-extrabold"))).children(name),
			reader.description(h.p.id("card-rule").class(cn("text-16"))).children(rule),
			...Option.match(play, {
				onNone: () =>
					Option.match(restingNote(held, on.beside.turn), {
						onNone: () => [],
						onSome: words => [h.p.class(cn("text-15 text-soft")).children(words)],
					}),
				onSome: () => [],
			}),
			h.div.class(cn("mt-1 flex items-center gap-2.5")).children(
				...Option.match(play, {
					onNone: () => [],
					onSome: attempt => [
						choice
							.play(
								h.button
									.key("play")
									.id(attempt.kind)
									.attr("type", "button")
									.attr("aria-label", `Play ${name}`)
									.class(button({ tone: "main" })),
								attempt,
							)
							.children("Play"),
					],
				}),
				reader
					.close(
						h.button
							.key("close")
							.id("card-close")
							.class(button({ tone: "quiet", size: "tight" })),
					)
					.children("Close"),
			),
		),
	]
}

/** A development card put up to read: what it does, and the button that plays it. */
export const readingMat = ({ choice, h }: CardMatInput) =>
	sheetView({
		sheet: choice.reader,
		frame: Option.none(),
		surface: h.div.class(cn(mat, focusRing, "flex items-center gap-4.5 phone:gap-3.5")),
		children: Option.match(choice.drawnReading, {
			onNone: () => [],
			onSome: drawn => readingWords({ choice, drawn, h }),
		}),
		h,
	})

const choiceTitle = ({ kind, cards }: Option.Option.Value<Choice["choice"]>) =>
	kind === "play-monopoly"
		? "Take every card of one kind"
		: Option.match(Array.head(held(cards)), {
				onNone: () => "Take two cards from the bank",
				onSome: resource => `1 ${resource}, and one more`,
			})

/** The resource a Monopoly or a Year of Plenty names. */
export const cardMat = ({ choice, h }: CardMatInput) =>
	sheetView({
		sheet: choice.picker,
		frame: Option.none(),
		surface: h.div.class(cn(mat, focusRing)),
		children: Option.match(choice.drawnChoice, {
			onNone: () => [],
			onSome: ({ choice: picked }) => [
				choice.picker
					.title(h.h2.class(matTitle).attr("aria-live", "polite"))
					.children(choiceTitle(picked)),
				h.div.class(stepRow).children(
					...Array.map(Resource.literals, resource =>
						choice.kind(h.div.key(resource), resource).children(
							choice
								.resource(
									h.button
										.id(`choose-${resource}`)
										.attr("type", "button")
										.class(
											cn(
												cardFace({ resource }),
												focusRing,
												rightClickable,
												"grid h-23 w-19.5 content-center justify-items-center gap-1 rounded-xl font-bold capitalize transition-press duration-140 ease-out enabled:active:scale-95 disabled:opacity-35 phone:w-15.5",
											),
										),
									resource,
								)
								.children(h.span.class(cn("size-14")).children(glyph(h, resource)), resource),
						),
					),
				),
				h.div
					.class(matActions)
					.children(
						choice.picker
							.close(h.button.id("choose-cancel").class(button({ tone: "quiet" })))
							.children("Keep the card"),
					),
			],
		}),
		h,
	})
