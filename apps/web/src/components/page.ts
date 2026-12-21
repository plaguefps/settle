import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { type Message } from "../app/message"
import { cn } from "../cn"
import { focusRing, microLabel } from "./styles"

type PageInput = {
	readonly footer: string
	readonly content: ReadonlyArray<View.Content<Message>>
	readonly h: Html.H<Message>
}

/** The page frame shared by the lobby and the table. */
export const page = ({ footer, content, h }: PageInput) =>
	h.div.class(cn("mx-auto max-w-page px-12 narrow:px-5.5")).children(
		h.header
			.class(cn("flex h-24 items-center justify-between border-b border-line narrow:h-19"))
			.children(
				h.a
					.attr("href", "/")
					.class(cn(focusRing, "flex items-center gap-2.5 text-27 font-extrabold tracking-title"))
					.children(
						h.span
							.class(cn("text-39 leading-none text-gold"))
							.attr("aria-hidden", "true")
							.children("⬡"),
						"Settle",
					),
				h.span
					.class(cn(microLabel, "text-subtle narrow:text-8 narrow:tracking-label-narrow"))
					.children("Base CATAN board"),
			),
		h.main.class(cn("pt-8.75 narrow:pt-6.75")).children(...content),
		h.footer
			.class(
				cn(
					"flex justify-between gap-5 border-t border-line pt-6 pb-7 text-9 font-bold tracking-footer text-faint narrow:text-8 narrow:tracking-footer-narrow",
				),
			)
			.children(
				h.span.children("Settle"),
				h.span.class(cn("font-normal tracking-normal")).children(footer),
			),
	)

type TablePageInput<R> = {
	readonly controls: ReadonlyArray<View.Content<Message>>
	readonly content: ReadonlyArray<View.Content<Message, R>>
	readonly h: Html.H<Message>
}

/** The game screen's frame: a short bar with the room, so the table fits the window. */
export const tablePage = <R = never>({ controls, content, h }: TablePageInput<R>) =>
	h.div
		.class(cn("mx-auto max-w-table px-5 pb-4 narrow:px-3"))
		.children(
			h.header
				.class(cn("flex h-11 items-center justify-between"))
				.children(
					h.span.class(cn("text-19 font-extrabold tracking-heading")).children("Settle"),
					h.div.class(cn("flex items-center gap-4")).children(...controls),
				),
			h.main.children(...content),
		)

type SectionHeadingInput = {
	readonly eyebrow: string
	readonly heading: string
	readonly controls: ReadonlyArray<View.Content<Message>>
	readonly h: Html.H<Message>
}

/** A section's eyebrow and heading, with the room bar beside them. */
export const sectionHeading = ({ eyebrow, heading, controls, h }: SectionHeadingInput) =>
	h.div
		.class(cn("flex items-center justify-between gap-5 narrow:items-start"))
		.children(
			h.div.children(
				h.p.class(cn(microLabel, "mb-2.5 text-bronze narrow:text-8")).children(eyebrow),
				h.h1.class(cn("text-display leading-display font-bold tracking-display")).children(heading),
			),
			h.div
				.class(
					cn("flex items-center gap-5 narrow:flex-col-reverse narrow:items-end narrow:gap-2.5"),
				)
				.children(...controls),
		)
