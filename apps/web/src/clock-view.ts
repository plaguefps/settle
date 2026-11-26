import type { Message } from "./message"
import type { OnlineModel } from "./online"
import type { DecisionClock } from "@settle/protocol"
import type { HtmlBuilder } from "foldkit/html"
import { Array, Option } from "effect"

const owes = {
	placement: "to place a settlement and road",
	roll: "to roll",
	turn: "to finish the turn",
	robber: "to move the robber",
	victim: "to choose a victim",
	"free-road": "to place a free road",
	trade: "to answer the trade offer",
	discard: "to discard",
} as const satisfies { readonly [Decision in DecisionClock["decision"]]: string }

const seatList = (seats: ReadonlyArray<string>) =>
	seats.length === 1
		? `Seat ${Array.getUnsafe(seats, 0)}`
		: `Seats ${Array.join(seats.slice(0, -1), ", ")} and ${Array.getUnsafe(seats, seats.length - 1)}`

const seconds = (milliseconds: number) => Math.ceil(Math.max(0, milliseconds) / 1000)

/**
 * Plain text for each public clock. A running clock counts down from the
 * `left` the room sent, by the local time elapsed since `anchor`.
 */
export const clockLines = ({
	clocks,
	countdown,
}: {
	readonly clocks: ReadonlyArray<DecisionClock>
	readonly countdown: OnlineModel["countdown"]
}): ReadonlyArray<string> => {
	const elapsed = Option.match(countdown.anchor, {
		onNone: () => 0,
		onSome: anchor => Math.max(0, countdown.now - anchor),
	})

	return Array.map(clocks, ({ decision, seats, timer }) => {
		const who = seatList(seats)

		switch (timer.kind) {
			case "running":
				return `${who} ${owes[decision]}: ${seconds(timer.left - elapsed)} s left.`
			case "paused":
				return `${who} ${owes[decision]}: ${seconds(timer.left)} s left, paused.`
			case "bot":
				// Only a placement or a turn is played out; every other decision is made at once.
				return `${who} ran out of time; the room is playing ${decision === "placement" ? "its placement" : "the rest of its turn"}.`
		}
	})
}

/** The clocks of the held view as plain text. Empty in the lobby and after a win. */
export const clockPanel = ({
	model,
	h,
}: {
	readonly model: OnlineModel
	readonly h: HtmlBuilder<Message>
}) =>
	h.div(
		[h.Id("clock-status"), h.Class("clock-status")],
		Array.map(
			Option.match(model.held, {
				onNone: () => [],
				onSome: ({ clocks }) => clockLines({ clocks, countdown: model.countdown }),
			}),
			line => h.p([], [line]),
		),
	)
