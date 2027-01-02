import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Option } from "effect"
import { Message } from "../../app/message"
import { ClaimSeat, CreateRoom, type AppModel } from "../../app/root"
import { showcaseBoard, showcasePieces } from "../../canvas/showcase"
import { svgBoard } from "../../canvas/svg-board"
import { cn } from "../../lib/cn"
import { dicePair } from "../table/dice"
import { pressable } from "../ui/pressable"
import { button } from "../ui/styles"
import { AccountStatus } from "./account"

type HomeInput = {
	readonly model: AppModel
	readonly banner: View.Content<Message>
	readonly h: Html.H<Message>
}

const lead = cn(
	"mt-7 mb-8 max-w-86 text-lead leading-tight font-medium text-pretty phone:mt-5 phone:mb-6",
)

/** What this browser may do here: start a room, join one, or wait for one. */
const invitation = (model: AppModel, h: Html.H<Message>) => {
	if (Option.isNone(model.code))
		return [
			h.p
				.key("lead")
				.class(lead)
				.children(
					"Clear the table and deal an island. Three or four can play, and bots take any empty chair.",
				),
			pressable({
				element: h.button
					.key("create")
					.id("create-room")
					.class(button({ tone: "main", size: "large" })),
				disabled: model.requesting,
				onPress: Message.ClickedCreateRoom(),
			}).children(h.isRunning(CreateRoom) ? "Creating room…" : "Create a room"),
		]

	if (model.connection.kind === "idle")
		return [
			h.p.key("lead").class(lead).children("There is a chair for you at this table."),
			pressable({
				element: h.button
					.key("join")
					.id("join-room")
					.class(button({ tone: "main", size: "large" })),
				disabled: model.requesting,
				onPress: Message.ClickedJoin(),
			}).children(h.isRunning(ClaimSeat) ? "Joining…" : "Join this room"),
		]

	return [
		h.p
			.key("lead")
			.class(lead)
			.children(
				model.connection.kind === "stopped" && model.connection.reason === "removed"
					? "You are no longer in this room. To play again, open the invite link the host sends you."
					: model.connection.kind === "unavailable" || model.connection.kind === "refused"
						? "This room cannot be loaded."
						: "Waiting for the room.",
			),
	]
}

/** The front page, and the door of a room this browser is not in yet. */
export const homePage = ({ model, banner, h }: HomeInput) =>
	h.main
		.attr("aria-label", "Game room")
		.class(
			cn(
				"grid min-h-window home-grid items-center overflow-clip pl-26 laptop:pl-14 phone:content-start phone:px-5.5 phone:pt-9",
			),
		)
		.children(
			h.div.class(cn("relative z-1")).children(
				h.h1
					.class(cn("text-display leading-display font-black tracking-display"))
					.children("Settle"),
				...invitation(model, h),
				AccountStatus(h, {
					props: { origin: model.origin, code: model.code },
					onEmit: { Failed: ({ text }) => Message.FailedAccount({ text }) },
				}),
				h.div.class(cn("mt-6 max-w-90")).children(banner),
			),
			h.div.class(cn("relative home-island")).children(
				svgBoard({
					board: showcaseBoard,
					pieces: showcasePieces,
					placed: [],
					rolled: Option.none(),
					ariaLabel: "An island of nineteen tiles, with towns and roads in four colours",
					h,
				}),
				h.div
					.attr("aria-hidden", "true")
					.class(cn("absolute bottom-3 left-0 inline-flex home-dice gap-3.5"))
					.children(...dicePair({ dice: [6, 4], thrown: false, h })),
			),
		)
