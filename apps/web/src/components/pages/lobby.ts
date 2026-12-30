import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { type SeatId } from "@settle/game-engine"
import { type LobbyStage, type RoomSettings, standardSettings } from "@settle/protocol"
import { cva } from "class-variance-authority"
import { Array, Option } from "effect"
import { Message } from "../../app/message"
import { type People } from "../../app/people"
import { inviteLink, mayConfigure, type AppModel } from "../../app/root"
import { type SeatColor } from "../../canvas/solids"
import { cn } from "../../lib/cn"
import { colorName, listed, type Names, seatColors } from "../../lib/wording"
import { pressable } from "../ui/pressable"
import { seatMark } from "../ui/seat-mark"
import { seatName } from "../ui/seat-name"
import { button, focusRing, note, paper } from "../ui/styles"
import { renamePopover, youAre } from "./rename"
import { isStandard, settingTiles } from "./settings"

/** Whether the taken seats can start a game: the first three, or all four. */
const contiguous = (claimed: ReadonlyArray<string>) =>
	(claimed.length === 3 || claimed.length === 4) &&
	Array.every(claimed, (seat, index) => seat === "ABCD"[index])

/** The seat the next player or bot to come takes. */
const firstOpen = (lobby: LobbyStage) =>
	Array.findFirst(lobby.seats, seat => !seat.claimed).pipe(Option.map(({ id }) => id))

const chair = cn(
	"grid size-full place-items-center rounded-2xl border-3 border-dashed border-ink/40 px-4 text-18 font-bold phone:px-2 phone:text-16",
)

/** Someone's place: a slip of paper with an edge in their seat's paint. */
const seatCard = cva(
	cn(
		paper,
		"flex size-full animate-set items-center gap-3 border-l-12 pr-4 pl-3.5 text-20 font-extrabold phone:gap-2 phone:border-l-8 phone:pr-2.5 phone:pl-2.5 phone:text-17 tiny:text-15",
	),
	{
		variants: {
			color: {
				red: "border-seat-red",
				blue: "border-seat-blue",
				orange: "border-seat-orange",
				// White paint would not show on paper.
				white: "border-podium-white",
			} satisfies { readonly [Name in SeatColor]: string },
		},
	},
)

/** The chairs stand in seat order: a row of four, or two by two on a phone. */
const seatPlace = cva("h-18 min-w-0 phone:h-16", {
	variants: {
		seat: {
			A: "col-start-1 row-start-1",
			B: "col-start-2 row-start-1",
			C: "col-start-3 row-start-1 phone:col-start-1 phone:row-start-2",
			D: "col-start-4 row-start-1 phone:col-start-2 phone:row-start-2",
		} satisfies { readonly [Name in SeatId]: string },
	},
})

type LobbyInput = {
	readonly model: AppModel
	readonly lobby: LobbyStage
	readonly settings: RoomSettings
	/** The seats the host gave to bots. */
	readonly bots: ReadonlyArray<SeatId>
	readonly people: People
	readonly banner: View.Content<Message>
	/** The room's own controls, in the corner. */
	readonly corner: View.Content<Message>
	readonly h: Html.H<Message>
}

type SeatInput = Pick<LobbyInput, "lobby" | "bots" | "people" | "h"> & {
	readonly renaming: AppModel["renaming"]
	readonly seat: LobbyStage["seats"][number]
	readonly busy: boolean
}

/** Who sits in a chair. */
const taken = ({ seat: { id }, lobby, bots, people, renaming, busy, h }: SeatInput) => {
	const { names, picture, isSignedIn } = people
	const you = id === lobby.viewer

	const role =
		id === lobby.host ? Option.some("host") : bots.includes(id) ? Option.some("bot") : Option.none()

	// Yours stands beside your name, which has a line over it already.
	const shownRole = role.pipe(
		Option.map(role =>
			h.span
				.class(cn("text-16 leading-none font-medium text-soft phone:text-14"))
				.children(` ${role}`),
		),
		Option.toArray,
	)

	return h.div
		.key("taken")
		.class(seatCard({ color: seatColors[id] }))
		.children(
			...(Option.isSome(picture(id))
				? [seatMark({ color: seatColors[id], picture: picture(id), over: false, h })]
				: []),
			!you
				? h.span.class(cn("grid min-w-0 flex-1 gap-0.5")).children(
						h.span
							.attr("data-slot", "player")
							.class(cn("line-clamp-2 leading-tight wrap-anywhere"))
							.children(...seatName({ name: names(id), h })),
						...shownRole,
					)
				: isSignedIn(id)
					? h.span.class(cn("min-w-0 flex-1")).children(youAre({ name: names(id), h }))
					: renamePopover({ name: names(id), renaming, h }),
			...(you ? shownRole : []),
			...(lobby.viewer === lobby.host && !you
				? [
						pressable({
							element: h.button
								.id(`remove-seat-${id}`)
								.class(
									cn(
										focusRing,
										"-mr-3 grid size-11 flex-none place-items-center rounded-full text-24 leading-none text-soft not-data-disabled:active:scale-95 phone:-mr-2",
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

type AddBotInput = Pick<LobbyInput, "lobby" | "h"> & { readonly busy: boolean }

/**
 * One button for the next empty chair, which it lies over. It moves from chair to chair, so it
 * keeps its focus from bot to bot.
 */
const addBot = ({ lobby, busy, h }: AddBotInput) =>
	lobby.viewer === lobby.host
		? firstOpen(lobby).pipe(
				Option.map(seat =>
					h.div
						.key("add-bot")
						.class(cn(seatPlace({ seat }), "z-1"))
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
			h.div
				.key("invite")
				.class(cn("flex min-w-0 items-center gap-2.5"))
				.children(
					h.label.class(cn("sr-only")).attr("for", "invite-link").children("Invite link"),
					h.input
						.id("invite-link")
						.class(
							cn(
								focusRing,
								"min-h-11 w-58 min-w-0 rounded-lg bg-paper/60 px-3 text-16 font-semibold text-ellipsis tablet:w-44 phone:w-0 phone:flex-1",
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

/** Before the game: who plays, and the rules they play by. */
export const lobbyPage = ({
	model,
	lobby,
	settings,
	bots,
	people,
	banner,
	corner,
	h,
}: LobbyInput) => {
	const claimed = Array.map(
		Array.filter(lobby.seats, seat => seat.claimed),
		seat => seat.id,
	)

	const ready = contiguous(claimed)
	const isHost = lobby.viewer === lobby.host
	const busy = Option.isSome(model.pending) || model.connection.kind !== "open"

	return h.main
		.attr("aria-label", "Game room")
		.class(
			cn(
				"relative mx-auto flex min-h-dvh max-w-295 flex-col justify-center gap-4 px-6 pt-14 pb-4 phone:justify-start phone:gap-4.5 phone:lobby-inset",
			),
		)
		.children(
			h.h1.class(cn("sr-only")).children("Room lobby"),
			banner,
			h.div
				.class(cn("grid grid-cols-4 gap-4 phone:grid-cols-2 phone:gap-x-2.5 phone:gap-y-3"))
				.children(
					h.ul
						.attr("aria-label", "Seats")
						.class(cn("contents"))
						.children(
							...Array.map(lobby.seats, seat =>
								h.li
									.key(seat.id)
									.id(`seat-${seat.id}`)
									.class(seatPlace({ seat: seat.id }))
									.children(
										seat.claimed
											? taken({ seat, lobby, bots, people, renaming: model.renaming, busy, h })
											: h.span
													.key("open")
													.class(
														cn(
															chair,
															"text-faded",
															// The button that seats a bot lies over the next chair.
															isHost && Option.contains(firstOpen(lobby), seat.id) && "opacity-0",
														),
													)
													.children("Empty chair"),
									),
							),
						),
					...addBot({ lobby, busy, h }),
				),
			settingTiles({
				settings,
				access: !isHost ? "read" : mayConfigure(model) ? "change" : "wait",
				cancelled: model.cancelled,
				h,
			}),
			h.div
				.class(
					cn(
						"flex flex-wrap items-center gap-x-6 gap-y-4 phone:flex-col phone:flex-nowrap phone:items-stretch",
					),
				)
				.children(
					...invite(model, h),
					...(isHost
						? [
								pressable({
									element: h.button
										.key("usual-rules")
										.id("usual-rules")
										.class(button({ tone: "quiet", size: "tight" })),
									// It stays in its place, and so keeps the focus, once there is nothing to put back.
									disabled: !mayConfigure(model) || isStandard(settings),
									onPress: Message.ChoseSettings({ settings: standardSettings }),
								}).children("Usual rules"),
							]
						: []),
					h.p
						.key("hint")
						.attr("data-slot", "hint")
						.class(cn(note, "flex-1 text-right text-pretty text-faded phone:text-center"))
						.children(hint(lobby, claimed, people.names)),
					...(isHost
						? [
								pressable({
									element: h.button
										.key("start-game")
										.id("start-game")
										.class(button({ tone: "main", size: "large" })),
									disabled: busy || !ready,
									onPress: Message.ClickedStart(),
								}).children(ready ? `Start game with ${claimed.length} players` : "Start game"),
							]
						: []),
				),
			...model.placementError.pipe(
				Option.map(text =>
					h.p
						.id("lobby-error")
						.attr("role", "alert")
						.class(
							cn(
								paper,
								"animate-slip self-end px-4 py-2 font-semibold text-short phone:self-center",
							),
						)
						.children(text),
				),
				Option.toArray,
			),
			h.div.class(cn("grid justify-center")).children(corner),
		)
}
