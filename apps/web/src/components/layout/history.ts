import type { Html } from "effect/ui/html"
import { Array } from "effect"
import { Popover } from "effect/ui/kit"
import { type LogEntry } from "../../app/events/log"
import { Message } from "../../app/message"
import { cn } from "../../lib/cn"
import { focusRing, matTitle, paper } from "../ui/styles"

type HistoryInput = {
	readonly log: ReadonlyArray<LogEntry>
	readonly open: boolean
	readonly h: Html.H<Message>
}

/** A quiet control in the table's corner. */
export const cornerButton = cn(
	focusRing,
	"inline-flex min-h-11 items-center rounded-lg px-2.5 font-bold whitespace-nowrap underline decoration-ink/30 decoration-2 underline-offset-4 active:scale-97",
)

/** Every move so far, newest first. It is one press away, since the table shows what matters now. */
export const historyPopover = ({ log, open, h }: HistoryInput) =>
	Popover(h, {
		key: "history",
		props: { open, side: "bottom", align: "start", sideOffset: 8, collisionPadding: 12 },
		onEmit: {
			RequestedOpen: () => Message.ToggledHistory({ open: true }),
			RequestedClose: () => Message.ToggledHistory({ open: false }),
			Settled: ({ open }) => Message.ToggledHistory({ open }),
		},
		view: popover =>
			h.div.children(
				popover
					.trigger({ element: h.button.id("history").class(cornerButton) })
					.children("History"),
				popover.portal(h.div)?.children(
					popover.positioner(h.div.class(cn("z-10"))).children(
						popover
							.popup(h.div.class(cn(paper, "popup w-80 px-4.5 pt-3.5 pb-4.5 outline-none")))
							.children(
								popover.title(h.h2.class(matTitle)).children("What happened"),
								h.ol
									.attr("data-slot", "history")
									.attr("tabindex", "0")
									.class(
										cn(
											focusRing,
											"grid max-h-100 gap-1.75 overflow-y-auto overscroll-contain rounded-md text-soft",
										),
									)
									.children(
										...(log.length === 0
											? [h.li.children("Moves show here as they are made.")]
											: Array.map(Array.reverse(log), ({ id, text }) =>
													h.li
														.key(String(id))
														.class(cn("first:font-semibold first:text-ink"))
														.children(text),
												)),
									),
							),
					),
				),
			),
	})

/** The same moves for a screen reader, which hears each one as it is made. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a view, called with the parent's h as every view is.
export const gameLog = (log: ReadonlyArray<LogEntry>, h: Html.H<Message>) =>
	h.div
		.id("game-log")
		.attr("role", "log")
		.attr("aria-label", "Game log")
		.class(cn("sr-only"))
		.children(
			...Array.map(Array.reverse(log), ({ id, text }) => h.p.key(String(id)).children(text)),
		)
