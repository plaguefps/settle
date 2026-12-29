import type { SeatId } from "@settle/game-engine"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Array, Option } from "effect"
import { Popover } from "effect/ui/kit"
import { type LogEntry, type LogLine, type LogPart, lineText, partText } from "../../app/events/log"
import { Message } from "../../app/message"
import { logNames, type People } from "../../app/people"
import { pieceArt, robberArt } from "../../canvas/solids"
import { cn } from "../../lib/cn"
import { seatColors } from "../../lib/wording"
import { awardPlaque } from "../table/awards"
import { dicePair } from "../table/dice"
import { developmentPicture } from "../ui/glyph"
import { seatMark } from "../ui/seat-mark"
import { seatName } from "../ui/seat-name"
import { cardFaces, focusRing, matTitle, paper } from "../ui/styles"

/** A quiet control in the table's corner. */
export const cornerButton = cn(
	focusRing,
	"inline-flex min-h-11 items-center rounded-lg px-2.5 font-bold whitespace-nowrap underline decoration-ink/30 decoration-2 underline-offset-4 active:scale-97",
)

type GameLogInput = {
	readonly log: ReadonlyArray<LogEntry>
	readonly viewer: SeatId
	readonly people: People
	readonly h: Html.H<Message>
}

/** Every card in the log is this high. */
const cardSize = cn("h-8")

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

/** A picture beside its word, on one line with it. */
const beside = cn("inline-flex items-center gap-1.5 align-middle font-semibold text-ink")

/** A picture in place of its words. */
const drawn = ({ said, h }: Pick<PartInput, "said" | "h">, picture: ReadonlyArray<Drawn>) =>
	h.span.children(
		h.span.class(cn("sr-only")).children(said),
		h.span
			.attr("aria-hidden", "true")
			.class(cn("inline-flex flex-wrap items-center gap-0.75 align-middle"))
			.children(...picture),
	)

const partView = ({ part, said, people, h }: PartInput): Drawn => {
	switch (part.kind) {
		case "text":
			return said
		case "seat": {
			const mark = seatMark({
				color: seatColors[part.seat],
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
			return h.span
				.class(beside)
				.children(
					said,
					h.span
						.class(cn("block h-8 w-8.5"))
						.children(pieceArt(h, part.piece, seatColors[part.seat])),
				)
		case "development":
			return h.span.class(cn(beside, "whitespace-nowrap")).children(
				said,
				h.span
					.attr("aria-hidden", "true")
					.class(cn(back, "overflow-hidden", part.card === "unknown" ? "dev-back" : "bg-ink"))
					.children(...(part.card === "unknown" ? [] : [developmentPicture(h, part.card)])),
			)
		case "dice":
			return h.span.class(beside).children(
				said,
				h.span
					.attr("aria-hidden", "true")
					.class(cn("inline-flex gap-1.5 text-24 leading-none"))
					.children(...dicePair({ dice: part.dice, thrown: false, h })),
			)
		case "robber":
			return h.span
				.class(beside)
				.children(said, h.span.class(cn("block h-8 w-6")).children(robberArt(h)))
		case "award":
			return drawn({ said, h }, [awardPlaque({ card: part.award, h })])
	}
}

/** Whether a line is a roll, which starts a turn. */
const isRoll = (parts: LogLine) => Array.some(parts, ({ kind }) => kind === "dice")

/** One line: who it is about in a column of its own, then what happened, with the pieces and cards it names. */
const logRow = ({ parts, viewer, people, h }: Omit<GameLogInput, "log"> & { parts: LogLine }) => {
	const says = partText(logNames(viewer)(people))
	const subject = Option.filter(Array.head(parts), part => part.kind === "seat")

	return [
		h.span.class(cn("grid h-9 w-7.5 flex-none place-items-center")).children(
			...subject.pipe(
				Option.map(({ seat }) =>
					seatMark({ color: seatColors[seat], picture: people.picture(seat), over: false, h }),
				),
				Option.toArray,
			),
		),
		h.span.class(cn("min-w-0 flex-1 leading-9 wrap-anywhere")).children(
			...Array.flatMap(parts, (part, index): ReadonlyArray<Drawn> => {
				const said = says(part, index)

				return index === 0 && part.kind === "seat"
					? [h.span.class(cn("font-bold text-ink")).children(...seatName({ name: said, h }))]
					: [...(index === 0 ? [] : [" "]), partView({ part, said, viewer, people, h })]
			}),
		),
	]
}

/** Every move so far, newest first. It is one press away, since the table shows what matters now. */
export const gameLogPopover = ({
	log,
	viewer,
	people,
	open,
	h,
}: GameLogInput & { readonly open: boolean }) =>
	Popover(h, {
		key: "game-log",
		props: { open, side: "bottom", align: "start", sideOffset: 8, collisionPadding: 12 },
		onEmit: {
			RequestedOpen: () => Message.ToggledGameLog({ open: true }),
			RequestedClose: () => Message.ToggledGameLog({ open: false }),
			Settled: ({ open }) => Message.ToggledGameLog({ open }),
		},
		view: popover =>
			h.div.children(
				popover
					.trigger({ element: h.button.id("game-log-open").class(cornerButton) })
					.children("Game Log"),
				popover.portal(h.div)?.children(
					popover.positioner(h.div.class(cn("z-10"))).children(
						popover
							.popup(
								h.div.class(
									cn(paper, "popup mat-width w-108 px-3 pt-3.5 pb-3 outline-none phone:px-2"),
								),
							)
							.children(
								popover.title(h.h2.class(matTitle)).children("Game Log"),
								h.ol
									.attr("data-slot", "game-log")
									.attr("tabindex", "0")
									.class(
										cn(
											focusRing,
											"log-height overflow-y-auto overscroll-contain rounded-md text-soft",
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
