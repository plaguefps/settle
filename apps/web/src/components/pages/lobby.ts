import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { type SeatId, SetupGeneration } from "@settle/game-engine"
import { type LobbyStage } from "@settle/protocol"
import { cva } from "class-variance-authority"
import { Array, Option } from "effect"
import { Message } from "../../app/message"
import { type People } from "../../app/people"
import { inviteLink, type AppModel } from "../../app/root"
import { type Place, placesFor } from "../../app/table/places"
import { setupPieces } from "../../app/table/screen"
import { cn } from "../../lib/cn"
import { colorName, listed, type Names, seatColors } from "../../lib/wording"
import { boardView } from "../board/board"
import { pressable } from "../ui/pressable"
import { seatMark } from "../ui/seat-mark"
import { seatName } from "../ui/seat-name"
import { button, focusRing, note, paper } from "../ui/styles"

/** Whether the taken seats can start a game: the first three, or all four. */
const contiguous = (claimed: ReadonlyArray<string>) =>
	(claimed.length === 3 || claimed.length === 4) &&
	Array.every(claimed, (seat, index) => seat === "ABCD"[index])

/** The seat the next player or bot to come takes. */
const firstOpen = (lobby: LobbyStage) =>
	Array.findFirst(lobby.seats, seat => !seat.claimed).pipe(Option.map(({ id }) => id))

/** Nothing is placed yet, so the first generation names the empty board. */
const emptyBoard = SetupGeneration.make(0)

const placeCard = cn(
	paper,
	"inline-flex min-h-15.5 animate-set items-center gap-2.75 px-4.5 text-23 font-extrabold phone:min-h-13.5 phone:gap-1.75 phone:px-2.25 phone:text-17 tiny:px-1.5 tiny:gap-1 tiny:text-15",
)

const chair = cn(
	"grid min-h-15.5 min-w-37 place-items-center rounded-2xl border-3 border-dashed border-ink/40 px-4.5 text-18 font-bold phone:min-h-24 phone:w-full phone:max-w-36 phone:min-w-0 phone:self-stretch phone:px-1.5 phone:text-16",
)

/** On a phone the others sit side by side, each on a card of the same size, with their picture over their name. */
const otherCard =
	"relative phone:min-h-24 phone:w-full phone:max-w-36 phone:flex-col phone:justify-start phone:gap-1.5 phone:self-stretch phone:px-1.5 phone:py-2.5 phone:text-16"

/** Where a side column is narrow, a name goes under the picture too. */
const namedCard =
	"px-3 py-1.5 text-19 tablet:min-w-30 tablet:flex-col tablet:justify-center tablet:gap-0.5 tablet:py-1 tablet:text-18"

const chairAt = cva("relative z-2 grid place-items-center gap-2", {
	variants: {
		place: {
			west: "area-west grow-east justify-self-center px-2 phone:px-1 phone:justify-self-stretch",
			north: "area-north phone:px-1",
			east: "area-east grow-west justify-self-center px-2 phone:px-1 phone:justify-self-stretch",
			mine: "area-mine self-center justify-self-start pl-8 tablet:pl-4 phone:self-start phone:justify-self-center phone:pt-3 phone:pl-0",
		} satisfies { readonly [Name in Place]: string },
	},
})

type LobbyInput = {
	readonly model: AppModel
	readonly lobby: LobbyStage
	/** The seats the host gave to bots. */
	readonly bots: ReadonlyArray<SeatId>
	readonly people: People
	readonly banner: View.Content<Message>
	/** The room's own controls, in the corner. */
	readonly corner: View.Content<Message>
	readonly h: Html.H<Message>
}

type SeatCardInput = Pick<LobbyInput, "lobby" | "bots" | "people" | "h"> & {
	readonly seat: LobbyStage["seats"][number]
	readonly busy: boolean
}

/** One chair: who sits there, or the way to fill it. */
const seatCard = ({
	seat: { id, claimed },
	lobby,
	bots,
	people: { names, isNamed, picture },
	busy,
	h,
}: SeatCardInput) => {
	const isHost = lobby.viewer === lobby.host

	if (!claimed)
		return (
			h.span
				.key("open")
				// The button that seats a bot lies over the next chair.
				.class(
					cn(chair, "text-faded", isHost && Option.contains(firstOpen(lobby), id) && "opacity-0"),
				)
				.children("Empty chair")
		)

	const you = id === lobby.viewer
	const named = isNamed(id) && !you

	const role =
		id === lobby.host ? Option.some("host") : bots.includes(id) ? Option.some("bot") : Option.none()

	return h.div
		.key("taken")
		.class(cn(placeCard, !you && otherCard, named && namedCard))
		.children(
			seatMark({ color: seatColors[id], picture: picture(id), over: !you, h }),
			h.span
				.class(
					cn(
						"grid gap-0.5",
						!you && "phone:w-full phone:grid-cols-1 phone:justify-items-center phone:text-center",
						named && "tablet:justify-items-center tablet:text-center",
					),
				)
				.children(
					h.span
						.attr("data-slot", you ? "you" : "player")
						.class(cn(isNamed(id) && (you ? "own-name" : "chair-name")))
						.children(
							// Everyone sees which chair is theirs by where it is, but a screen reader does not.
							...(you ? [h.span.class(cn("sr-only")).children("You are ")] : []),
							...seatName({ name: names(id), h }),
						),
					...role.pipe(
						Option.map(role =>
							h.span
								.class(cn("text-16 leading-none font-medium text-soft phone:text-14"))
								.children(` ${role}`),
						),
						Option.toArray,
					),
				),
			...(isHost && !you
				? [
						pressable({
							element: h.button
								.id(`remove-seat-${id}`)
								.class(
									cn(
										focusRing,
										"-mr-3 grid size-11 place-items-center rounded-full text-24 leading-none text-soft not-data-disabled:active:scale-95 phone:absolute phone:top-0 phone:right-0 phone:mr-0 phone:place-items-start phone:justify-items-end phone:pt-1.5 phone:pr-2",
										named &&
											"tablet:absolute tablet:top-0 tablet:right-0 tablet:mr-0 tablet:place-items-start tablet:justify-items-end tablet:pt-1.5 tablet:pr-2",
									),
								)
								.attr("aria-label", `Remove ${names(id)}`),
							disabled: busy,
							onPress: Message.ClickedRemove({ seat: id }),
						}).children("×"),
					]
				: []),
		)
}

type AddBotInput = Pick<LobbyInput, "lobby" | "h"> & {
	readonly busy: boolean
	readonly placeOf: (seat: SeatId) => Place
}

/** One button for the next empty chair. It moves with the chairs, so it keeps its focus from bot to bot. */
const addBot = ({ lobby, busy, placeOf, h }: AddBotInput) =>
	lobby.viewer === lobby.host
		? firstOpen(lobby).pipe(
				Option.map(seat =>
					h.div
						.key("add-bot")
						.class(chairAt({ place: placeOf(seat) }))
						.children(
							pressable({
								element: h.button
									.id("add-bot")
									.class(
										cn(
											chair,
											focusRing,
											"bg-paper/50 transition-press duration-140 ease-out hover:bg-paper/80 not-data-disabled:active:scale-97 data-disabled:text-off-ink",
										),
									),
								disabled: busy,
								onPress: Message.ClickedAddBot(),
							}).children("Seat a bot"),
						),
				),
				Option.toArray,
			)
		: []

const invite = (model: AppModel, h: Html.H<Message>) =>
	inviteLink(model).pipe(
		Option.map(link =>
			h.div.class(cn("flex min-w-0 items-center gap-2.5")).children(
				h.label.class(cn("sr-only")).attr("for", "invite-link").children("Invite link"),
				h.input
					.id("invite-link")
					.class(
						cn(
							focusRing,
							"min-h-11 w-64 min-w-0 phone:w-50 rounded-lg bg-paper/60 px-3 text-16 font-semibold text-ellipsis tablet:w-44",
						),
					)
					.value(link)
					.attr("readonly", ""),
				pressable({
					element: h.button.id("copy-invite").class(button()),
					disabled: false,
					onPress: Message.ClickedCopyInvite(),
				}).children("Copy link"),
			),
		),
		Option.toArray,
	)

/** What the host still needs, or what everyone else waits for. */
const hint = (lobby: LobbyStage, claimed: ReadonlyArray<SeatId>, names: Names) => {
	if (lobby.viewer !== lobby.host) return `Waiting for ${names(lobby.host)} to start the game.`

	if (claimed.length === 4) return "Everyone is here."

	if (contiguous(claimed)) return "Start now with three, or fill the last chair first."

	const needed = Array.filter(["A", "B", "C"] as const, seat => !claimed.includes(seat))

	// A removal can leave a gap before a taken seat, and play goes round without one.
	return claimed.length >= 3
		? `${listed(Array.map(needed, colorName))}'s chair must be filled before you can start.`
		: `Send the link to friends, or seat bots. You need ${needed.length} more.`
}

/** The table before the game: the island it will be played on, and a chair on each side. */
export const lobbyPage = ({ model, lobby, bots, people, banner, corner, h }: LobbyInput) => {
	const claimed = Array.map(
		Array.filter(lobby.seats, seat => seat.claimed),
		seat => seat.id,
	)

	const ready = contiguous(claimed)
	const busy = Option.isSome(model.pending) || model.connection.kind !== "open"

	const placed = placesFor(
		lobby.viewer,
		Array.map(lobby.seats, ({ id }) => id),
	)

	const placeOf = (seat: SeatId): Place =>
		Option.match(
			Array.findFirst(placed, ({ seat: id }) => id === seat),
			{ onNone: () => "mine", onSome: ({ place }) => place },
		)

	return h.main
		.attr("aria-label", "Game room")
		.class(
			cn(
				"relative grid h-dvh min-h-140 table-grid overflow-x-clip phone:h-auto phone:min-h-dvh phone:gap-y-1.5 phone:table-inset",
			),
		)
		.children(
			h.h1.class(cn("sr-only")).children("Room lobby"),
			banner,
			h.div.class(cn("relative area-board board-size self-center justify-self-center")).children(
				boardView({
					board: lobby.board,
					pieces: setupPieces({
						setup: {
							generation: emptyBoard,
							roads: [],
							settlements: [],
							seats: [],
						},
						robber: lobby.board.robber,
					}),
					placed: [],
					rolled: Option.none(),
					h,
				}),
			),
			h.ul
				.attr("aria-label", "Seats")
				.class(cn("contents"))
				.children(
					...Array.map(lobby.seats, seat =>
						h.li
							.key(seat.id)
							.id(`seat-${seat.id}`)
							.class(chairAt({ place: placeOf(seat.id) }))
							.children(seatCard({ seat, lobby, bots, people, busy, h })),
					),
				),
			...addBot({ lobby, busy, placeOf, h }),
			h.div
				.class(
					cn(
						"area-mine z-2 grid justify-items-center gap-3 self-center justify-self-center tablet:justify-self-end tablet:pr-6 phone:justify-self-center phone:self-start phone:px-4 phone:pt-22",
					),
				)
				.children(
					h.div
						.class(
							cn(
								"flex items-center justify-center gap-6.5 tablet:gap-4 phone:flex-col phone:gap-4",
							),
						)
						.children(
							...invite(model, h),
							...(lobby.viewer === lobby.host
								? [
										pressable({
											element: h.button
												.id("start-game")
												.class(button({ tone: "main", size: "large" })),
											disabled: busy || !ready,
											onPress: Message.ClickedStart(),
										}).children(ready ? `Start game with ${claimed.length} players` : "Start game"),
									]
								: []),
						),
					h.p
						.attr("data-slot", "hint")
						.class(cn(note, "text-center text-faded"))
						.children(hint(lobby, claimed, people.names)),
					...model.placementError.pipe(
						Option.map(text =>
							h.p
								.id("lobby-error")
								.attr("role", "alert")
								.class(cn(paper, "animate-slip px-4 py-2 font-semibold text-short"))
								.children(text),
						),
						Option.toArray,
					),
				),
			corner,
		)
}
