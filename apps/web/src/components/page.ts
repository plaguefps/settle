import type { View } from "@effect/ui"
import type { Html } from "@effect/ui/html"
import { cn } from "cn"
import { type Message } from "../app/message"
import { focusRing, microLabel } from "./styles"

/** The page frame shared by the lobby and the table. */
export const page = ({
	footer,
	content,
	h,
}: {
	readonly footer: string
	readonly content: ReadonlyArray<View.Content<Message>>
	readonly h: Html.H<Message>
}) =>
	h.div.class("mx-auto max-w-[1200px] px-12 narrow:px-5.5").children(
		h.header
			.class("flex h-24 items-center justify-between border-b border-line narrow:h-19")
			.children(
				h.a
					.attr("href", "/")
					.class(
						cn(focusRing, "flex items-center gap-2.5 text-[27px] font-extrabold tracking-[-1px]"),
					)
					.children(
						h.span
							.class("text-[39px] leading-none text-[#997c42]")
							.attr("aria-hidden", String(true))
							.children("⬡"),
						"Settle",
					),
				h.span
					.class(cn(microLabel, "text-subtle narrow:text-[8px] narrow:tracking-[1px]"))
					.children("Base CATAN board"),
			),
		h.main.class("pt-8.75 narrow:pt-6.75").children(...content),
		h.footer
			.class(
				"flex justify-between gap-5 border-t border-line pt-6 pb-7 text-[9px] font-bold tracking-[1.2px] text-[#74858d] narrow:text-[8px] narrow:tracking-[0.6px]",
			)
			.children(
				h.span.children("Settle"),
				h.span.class("font-normal tracking-[0px]").children(footer),
			),
	)

/** A section's eyebrow and heading, with the room bar beside them. */
export const sectionHeading = ({
	eyebrow,
	heading,
	controls,
	h,
}: {
	readonly eyebrow: string
	readonly heading: string
	readonly controls: ReadonlyArray<View.Content<Message>>
	readonly h: Html.H<Message>
}) =>
	h.div
		.class("flex items-center justify-between gap-5 narrow:items-start")
		.children(
			h.div.children(
				h.p.class(cn(microLabel, "mb-2.5 text-[#7c704f] narrow:text-[8px]")).children(eyebrow),
				h.h1
					.class("text-[clamp(26px,3.4vw,38px)] leading-[1.2] font-bold tracking-[-1.7px]")
					.children(heading),
			),
			h.div
				.class("flex items-center gap-5 narrow:flex-col-reverse narrow:items-end narrow:gap-2.5")
				.children(...controls),
		)
