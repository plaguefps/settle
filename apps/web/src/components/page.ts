import type { View } from "@effect/ui"
import type { Html } from "@effect/ui/html"
import { type Message } from "../app/message"

/** The page frame shared by the lobby and online play. */
export const page = ({
	footer,
	content,
	h,
}: {
	readonly footer: string
	readonly content: ReadonlyArray<View.Content<Message>>
	readonly h: Html.H<Message>
}) =>
	h.div.class("table").children(
		h.header.class("masthead").children(
			h.a
				.attr("href", "/")
				.class("wordmark")
				.children(h.span.class("mark").attr("aria-hidden", String(true)).children("⬡"), "Settle"),
			h.span.class("edition").children("Base CATAN board"),
		),
		h.main.children(...content),
		h.footer.class("page-footer").children(h.span.children("Settle"), h.span.children(footer)),
	)
