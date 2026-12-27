import type { PublicSeat } from "@settle/game-engine"
import type { Html } from "effect/ui/html"
import { Option } from "effect"
import { cn } from "../../lib/cn"
import { dot } from "./styles"

type SeatMarkInput<M> = {
	readonly color: PublicSeat["color"]
	/** Where the player's picture is, if they have one. */
	readonly picture: Option.Option<string>
	readonly h: Html.H<M>
}

/**
 * What marks a player beside their name: a chip of their paint, or their picture framed in it. The
 * paint fills the frame, so a picture that does not load leaves a larger chip:
 * it is a background, because a browser draws a broken image in place of one that failed.
 */
export const seatMark = <M>({ color, picture, h }: SeatMarkInput<M>) =>
	Option.match(picture, {
		onNone: () => h.span.class(dot({ color })).attr("aria-hidden", "true"),
		onSome: src =>
			h.span
				.class(
					cn(
						dot({ color }),
						"size-7.5 overflow-hidden rounded-full p-0.75 phone:size-5 phone:p-0.5",
					),
				)
				.attr("aria-hidden", "true")
				.children(
					h.span
						.attr("data-slot", "avatar")
						.class(cn("block size-full rounded-full bg-cover bg-center"))
						.style({ backgroundImage: `url("${src}")` }),
				),
	})
