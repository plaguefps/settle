import type { Html } from "effect/ui/html"
import { Array } from "effect"
import { type LogEntry } from "../app/log"
import { type Message } from "../app/message"
import { cn } from "../cn"
import { tightRing } from "./styles"

type GameLogInput = {
	readonly log: ReadonlyArray<LogEntry>
	readonly h: Html.H<Message>
}

/** The game log, newest line first. It scrolls on its own, so the page does not grow with it. */
export const gameLog = ({ log, h }: GameLogInput) =>
	h.section
		.attr("aria-label", "Log")
		.class(cn("flex min-h-40 flex-1 flex-col gap-1.5"))
		.children(
			h.h2.class(cn("text-13 font-semibold text-muted-strong")).children("Game log"),
			h.div
				.id("game-log")
				.attr("role", "log")
				.attr("aria-label", "Game log")
				.attr("tabindex", "0")
				.class(
					cn(
						tightRing,
						"min-h-0 flex-1 basis-0 overflow-y-auto rounded-md border border-line bg-white px-3 py-1.5 text-14 leading-normal text-muted-strong narrow:max-h-80 narrow:basis-auto",
					),
				)
				.children(
					Array.map(Array.reverse(log), ({ id, text }) =>
						h.p
							.key(String(id))
							.class(
								cn(
									"border-b border-line/60 py-1 last:border-b-0 first:font-semibold first:text-ink",
								),
							)
							.children(text),
					),
				),
		)
