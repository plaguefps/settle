import type { Html } from "effect/ui/html"
import { Array } from "effect"
import { nameParts } from "../../lib/wording"

type SeatNameInput<M> = { readonly name: string; readonly h: Html.H<M> }

/** A player's name, which a line too short for it breaks between its words. */
export const seatName = <M>({ name, h }: SeatNameInput<M>) =>
	Array.flatMap(nameParts(name), (part, index) => (index === 0 ? [part] : [h.wbr, part]))
