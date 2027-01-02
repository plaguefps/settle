import type { SeatId } from "@settle/game-engine"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Array, Option } from "effect"
import { Popover, Toggle } from "effect/ui/kit"
import { type LogEntry, type LogLine, type LogPart, lineText, partText } from "../../app/events/log"
import { Message } from "../../app/message"
import { logNames, type People } from "../../app/people"
import { pieceArt, robberArt } from "../../canvas/solids"
import { cn } from "../../lib/cn"
import { awardPlaque } from "../table/awards"
import { dicePair } from "../table/dice"
import { developmentPicture } from "../ui/glyph"
import { seatMark } from "../ui/seat-mark"
import { seatName } from "../ui/seat-name"
import { cardFaces, focusRing, matTitle, paper } from "../ui/styles"
import { cornerButton, cornerIcon, cornerTip } from "./corner-button"

type GameLogInput = {
	readonly log: ReadonlyArray<LogEntry>
	readonly viewer: SeatId
	readonly people: People
	readonly h: Html.H<Message>
}

/** Every card in the log is this high. */
const cardSize = cn("h-7.5")

const back = cn(cardSize, "aspect-card flex-none rounded-md border-2 border-white shadow-card")

/** A few backs, or one and how many there are. */
const backs = (h: Html.H<Message>, count: number) =>
	count > 4
		? [h.span.class(cn(back, "bg-back")), h.span.class(cn("font-extrabold")).children(`×${count}`)]
		: Array.makeBy(count, () => h.span.class(cn(back, "bg-back")))

type PartInput = Omit<GameLogInput, "log"> & {
	readonly part: LogPart
	/** What the part is called, which a screen reader hears where the page draws it. */
	readonly said: string
}

/** Something in a line: words, or an element. */
type Drawn = View.Content<Message> | string

/** A picture beside its word, on one line with it. The picture is as high as a line, and the word keeps to its own. */
const beside = cn("font-semibold whitespace-nowrap text-ink")

const picture = cn("ml-1.5 inline-flex align-middle")

/** A picture in place of its words. */
const drawn = ({ said, h }: Pick<PartInput, "said" | "h">, art: ReadonlyArray<Drawn>) =>
	h.span.children(
		h.span.class(cn("sr-only")).children(said),
		h.span
			.attr("aria-hidden", "true")
			.class(cn("inline-flex flex-wrap items-center gap-0.75 align-middle"))
			.children(...art),
	)

const partView = ({ part, said, people, h }: PartInput): Drawn => {
	switch (part.kind) {
		case "text":
			return said
		case "seat": {
			const mark = seatMark({
				color: people.color(part.seat),
				picture: people.picture(part.seat),
				over: false,
				h,
			})

			return h.span
				.class(cn("font-bold text-ink"))
				.children(
					h.span.class(cn("mr-1.25 inline-flex align-middle")).children(mark),
					...seatName({ name: said, h }),
				)
		}

		case "cards":
			return drawn({ said, h }, cardFaces(h, part.cards, cardSize))
		case "hidden":
			return drawn({ said, h }, backs(h, part.count))
		case "piece":
			return h.span.class(beside).children(
				said,
				h.span
					.class(
						cn(
							picture,
							// A road lies low in the box the pieces share, and is the smallest in it.
							part.piece === "road" ? "-my-1 h-9.5 w-10 -translate-y-1" : "h-7.5 w-8",
						),
					)
					.children(pieceArt(h, part.piece, people.color(part.seat))),
			)
		case "development":
			return h.span.class(beside).children(
				said,
				h.span
					.attr("aria-hidden", "true")
					.class(
						cn(picture, back, "overflow-hidden", part.card === "unknown" ? "dev-back" : "bg-ink"),
					)
					.children(...(part.card === "unknown" ? [] : [developmentPicture(h, part.card)])),
			)
		case "dice":
			return h.span.class(beside).children(
				said,
				h.span
					.attr("aria-hidden", "true")
					.class(cn(picture, "gap-1.5 text-22 leading-none"))
					.children(...dicePair({ dice: part.dice, thrown: false, h })),
			)
		case "robber":
			return h.span
				.class(beside)
				.children(said, h.span.class(cn(picture, "h-7.5 w-6")).children(robberArt(h)))
		case "award":
			return drawn({ said, h }, [awardPlaque({ card: part.award, h })])
	}
}

/** Whether a line is a roll, which starts a turn. */
const isRoll = (parts: LogLine) => Array.some(parts, ({ kind }) => kind === "dice")

/** One line: who it is about in a column of its own, then what happened, with the pieces and cards it names. */
const logRow = ({ parts, viewer, people, h }: Omit<GameLogInput, "log"> & { parts: LogLine }) => {
	const says = partText(logNames(viewer)({ ...people, names: people.shortNames }))
	const subject = Option.filter(Array.head(parts), part => part.kind === "seat")

	return [
		h.span.class(cn("grid h-8.5 w-7.5 flex-none place-items-center")).children(
			...subject.pipe(
				Option.map(({ seat }) =>
					seatMark({ color: people.color(seat), picture: people.picture(seat), over: false, h }),
				),
				Option.toArray,
			),
		),
		h.span.class(cn("min-w-0 flex-1 leading-8.5 wrap-anywhere")).children(
			...Array.flatMap(parts, (part, index): ReadonlyArray<Drawn> => {
				const said = says(part, index)

				return index === 0 && part.kind === "seat"
					? [h.span.class(cn("font-bold text-ink")).children(...seatName({ name: said, h }))]
					: [...(index === 0 ? [] : [" "]), partView({ part, said, viewer, people, h })]
			}),
		),
	]
}

/** Keeps the log open beside the game, or lets it close again. A phone has no room beside the game, so it has no pin. */
const pinToggle = (h: Html.H<Message>, pinned: boolean) =>
	Toggle(h, {
		element: h.button.id("game-log-pin"),
		props: { pressed: pinned },
		onToggle: ({ pressed }) => Message.PinnedGameLog({ pinned: pressed }),
	})
		.attr("aria-label", "Keep the Game Log open")
		.attr("title", pinned ? "Unpin" : "Keep open")
		.class(
			cn(
				focusRing,
				"absolute -top-1.5 left-0 grid size-9 phone:hidden place-items-center rounded-lg transition-press duration-120 ease-out after:absolute after:-inset-1 active:scale-94",
				pinned ? "bg-ink text-white" : "text-soft hover:bg-plain hover:text-ink",
			),
		)
		.children(
			// A drawing pin.
			cornerIcon({ solids: [], lines: ["M9 4h6l-.8 6 3.3 3v2h-11v-2l3.3-3z", "M12 15v5.5"], h }),
		)

/** Every move so far, newest first. It is one press away, since the table shows what matters now. */
export const gameLogPopover = ({
	log,
	viewer,
	people,
	open,
	pinned,
	tip,
	h,
}: GameLogInput & {
	readonly open: boolean
	readonly pinned: boolean
	readonly tip: boolean
}) =>
	Popover(h, {
		key: "game-log",
		props: { open, side: "right", align: "start", sideOffset: 8, collisionPadding: 12 },
		onEmit: {
			RequestedOpen: () => Message.ToggledGameLog({ open: true }),
			RequestedClose: ({ reason }) => {
				if (!pinned || reason === "trigger-press") return Message.ToggledGameLog({ open: false })

				// The popover takes the key even when it stays, so the table still hears it.
				return reason === "escape-key"
					? Message.PressedEscape()
					: Message.ToggledGameLog({ open: true })
			},
			Settled: ({ open }) => Message.ToggledGameLog({ open }),
		},
		view: popover =>
			h.div.children(
				cornerTip({
					control: "game-log",
					label: "Game Log",
					shown: tip,
					open,
					h,
					view: trigger =>
						popover
							.trigger({
								element: trigger(h.button.id("game-log-open").class(cornerButton({ open }))),
							})
							.children(
								// A written page.
								cornerIcon({
									solids: [],
									lines: ["M5.5 3.5h13v17h-13z", "M9 8.5h6M9 12h6M9 15.5h3.5"],
									h,
								}),
								h.span.class(cn("sr-only")).children("Game Log"),
							),
				}),
				popover.portal(h.div)?.children(
					popover.positioner(h.div.class(cn("z-10 in-window-pixels"))).children(
						popover
							.popup(
								h.div.class(
									cn(
										paper,
										"popup to-scale mat-width px-3 pt-3.5 pb-3 outline-none phone:px-2",
										// Narrow enough beside the game to leave the board and the offers on it in sight.
										pinned ? "w-80" : "w-108",
									),
								),
							)
							.children(
								h.div
									.class(cn("relative"))
									.children(
										popover.title(h.h2.class(matTitle)).children("Game Log"),
										pinToggle(h, pinned),
									),
								popover
									.initialFocus(h.ol)
									.attr("data-slot", "game-log")
									.attr("tabindex", "0")
									.on("focus", () => Message.FocusedGameLog({ focused: true }))
									.on("blur", () => Message.FocusedGameLog({ focused: false }))
									.class(
										cn(
											focusRing,
											// The words for a screen reader are placed, so without `relative` they would lengthen the page.
											"relative log-height overflow-y-auto overscroll-contain rounded-md text-soft",
										),
									)
									.children(
										...(log.length === 0
											? [
													h.li
														.class(cn("px-2 text-center"))
														.children("Moves show here as they are made."),
												]
											: Array.map(Array.reverse(log), ({ id, parts }) =>
													h.li
														.key(String(id))
														.class(
															cn(
																"flex gap-2 px-2 py-0.5 first:rounded-xl first:bg-plain first:py-1.5",
																// The turn before lies under its roll.
																isRoll(parts) &&
																	"mb-1.5 border-b-2 border-ink/10 pb-1.5 last:mb-0 last:border-0",
															),
														)
														.children(...logRow({ parts, viewer, people, h })),
												)),
									),
							),
					),
				),
			),
	})

/** The same moves for a screen reader, which hears each one as it is made. */
export const gameLog = ({ log, viewer, people, h }: GameLogInput) => {
	const said = lineText(logNames(viewer)(people))

	return h.div
		.id("game-log")
		.attr("role", "log")
		.attr("aria-label", "Game log")
		.class(cn("sr-only"))
		.children(
			...Array.map(Array.reverse(log), ({ id, parts }) =>
				h.p.key(String(id)).children(said(parts)),
			),
		)
}
