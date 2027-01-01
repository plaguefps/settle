import type { Html } from "effect/ui/html"
import { type PlayerView, type PublicSeat } from "@settle/game-engine"
import { type SeatColor } from "@settle/protocol"
import { cva } from "class-variance-authority"
import { Array, Option, Order } from "effect"
import { Dialog } from "effect/ui/kit"
import { Message } from "../../app/message"
import { type People } from "../../app/people"
import { TurnStatus } from "../../app/refs"
import { EnterNextRoom } from "../../app/root"
import { pointsOf, type Screen } from "../../app/table/screen"
import { cn } from "../../lib/cn"
import { nameFor } from "../../lib/wording"
import { pressable } from "../ui/pressable"
import { button, focusRing } from "../ui/styles"
import { winnerText } from "./turn-status"

const step = cva(
	"podium-step animate-rise rounded-t-xl rounded-b-sm pt-1.5 text-26 leading-tight font-black",
	{
		variants: {
			color: {
				red: "bg-main text-white",
				blue: "bg-seat-blue text-white",
				orange: "bg-seat-orange text-ink",
				white: "bg-podium-white text-ink",
			} satisfies { readonly [Name in SeatColor]: string },
		},
	},
)

/** Every seat, the winner first and the rest by points. */
const standing = (view: PlayerView) => {
	const isWinner = ({ id }: PublicSeat) => Option.exists(view.winner, ({ seat }) => seat === id)

	return Array.sort(
		view.seats,
		Order.combine(
			Order.mapInput(Order.flip(Order.Boolean), isWinner),
			Order.mapInput(Order.flip(Order.Number), pointsOf(view)),
		),
	)
}

type NextGameInput = { readonly next: Screen["next"]; readonly h: Html.H<Message> }

const nextLabel = ({ next, h }: NextGameInput) => {
	if (h.isRunning(EnterNextRoom)) return next.ready ? "Joining…" : "Opening a new room…"

	return next.ready ? "Join the new room" : "Play again"
}

type FinalScoreInput = {
	readonly next: Screen["next"]
	readonly view: PlayerView
	readonly people: People
	readonly open: boolean
	readonly h: Html.H<Message>
}

/** The end of the game: who won, how everyone stood, and the way to the next one. */
export const finalScore = ({
	next,
	view,
	people: { names, shortNames, color },
	open,
	h,
}: FinalScoreInput) =>
	Dialog(h, {
		key: "score",
		props: { open: open && Option.isSome(view.winner) },
		onEmit: {
			RequestedOpen: () => Message.ToggledScore({ open: true }),
			RequestedClose: () => Message.ToggledScore({ open: false }),
			Settled: ({ open }) => Message.ToggledScore({ open }),
		},
		view: dialog =>
			h.div.class(cn("contents")).children(
				dialog.portal(h.div)?.children(
					dialog.backdrop(
						h.div.class(
							cn(
								"fixed inset-0 z-20 bg-dusk/55 transition-opacity duration-240 data-ending-style:opacity-0 data-starting-style:opacity-0",
							),
						),
					),
					dialog.viewport(h.div.class(cn("fixed inset-0 z-20 grid place-items-center"))).children(
						dialog
							.popup(
								h.div.class(
									cn(
										"grid justify-items-center gap-5 rounded-3xl bg-paper px-11 pt-8 pb-9 shadow-mat transition duration-420 ease-out outline-none data-ending-style:opacity-0 data-ending-style:duration-160 data-starting-style:translate-y-7.5 data-starting-style:scale-96 data-starting-style:opacity-0 mat-width phone:px-4.5 phone:pt-7 phone:pb-8",
									),
								),
							)
							.children(
								dialog
									.title(
										h.h2.class(
											cn(
												"text-center text-56 leading-none font-black tracking-tight text-balance wrap-anywhere phone:text-40",
											),
										),
									)
									.children(
										Option.match(view.winner, {
											onNone: () => "",
											onSome: ({ seat }) =>
												seat === view.own.id
													? "You win!"
													: `${nameFor(view.own.id, shortNames)(seat)} wins!`,
										}),
									),
								dialog
									.initialFocus(
										h.p
											.ref(TurnStatus)
											.id("turn-status")
											.attr("tabindex", String(-1))
											.class(cn(focusRing, "-mt-2 rounded-md text-center text-balance text-soft")),
									)
									.children(winnerText(view, shortNames)),
								h.ol
									.attr("data-slot", "score")
									.attr("aria-label", "Final score")
									.class(cn("flex items-end gap-2.5"))
									.children(
										...Array.map(standing(view), seat => {
											const points = pointsOf(view)(seat)

											return h.li
												.key(seat.id)
												.style({ "--points": String(points) })
												.class(cn("grid w-20.5 gap-1.5 text-center font-bold phone:w-17"))
												.children(
													h.span
														.class(cn("name-lines"))
														.children(nameFor(view.own.id, names)(seat.id)),
													h.span.class(cn("sr-only")).children(" "),
													h.span
														.class(step({ color: color(seat.id) }))
														.children(
															String(points),
															h.span.class(cn("sr-only")).children(" points"),
														),
												)
										}),
									),
								...(next.allowed
									? []
									: [
											h.p
												.key("next-game")
												.id("next-game")
												.class(cn("text-center text-balance text-soft"))
												.children(
													"The host can start another game. You will join it automatically.",
												),
										]),
								...next.problem.pipe(
									Option.map(problem =>
										h.p
											.key("next-problem")
											.id("next-problem")
											.attr("role", "alert")
											.class(cn("max-w-90 text-center text-balance"))
											.children(problem),
									),
									Option.toArray,
								),
								h.div.class(cn("flex flex-wrap items-center justify-center gap-2.5")).children(
									...(next.allowed
										? [
												pressable({
													element: h.button
														.key("play-again")
														.id("play-again")
														.class(button({ tone: "main" })),
													disabled: next.busy,
													onPress: Message.ClickedPlayAgain(),
												}).children(nextLabel({ next, h })),
											]
										: []),
									dialog
										.close(h.button.id("see-board").class(button({ tone: "quiet", size: "tight" })))
										.children("See the board"),
									// Loading the home page closes this tab's socket, so the next game does not take it along.
									h.a
										.key("go-home")
										.id("go-home")
										.attr("href", "/")
										.class(button({ tone: "quiet", size: "tight" }))
										.children("Go home"),
								),
							),
					),
				),
			),
	})
