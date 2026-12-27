import { type DevelopmentCard, type PlayerView, SeatId } from "@settle/game-engine"
import { type LastAction, type RoomStage } from "@settle/protocol"
import { Array, Effect, Option, Schema } from "effect"
import { Command } from "effect/ui"
import { Toaster } from "effect/ui/kit"
import { cardsOf, totalOf } from "../../lib/cards"
import { developmentWords, formatCards, type Names, seatColors } from "../../lib/wording"
import { boughtCard } from "./log"

/** What one roll paid. The tiles that paid light up, and each seat's gain shows at its place. */
export const Harvest = Schema.Struct({
	/** The room's version of the roll, which names it. */
	at: Schema.Int,
	/** The seats that got cards, and how many. */
	gains: Schema.Array(Schema.Struct({ seat: SeatId, count: Schema.Int })),
})

/** Something that changes a player's plans, on its own card for a few seconds. The log keeps the rest. */
export const News = Schema.Struct({
	title: Schema.String,
	note: Schema.String,
	/** The seat it is about, whose colour marks it. */
	seat: SeatId,
	/** Milliseconds it waits, so that it does not name a card still face down in the air. */
	wait: Schema.Int,
})

export type News = typeof News.Type

/** Lays one piece of news on the table. */
export class ShowNews extends Command.Service<ShowNews>()("app/ShowNews", {
	args: { id: Schema.String, news: News },
}) {}

export const showNewsLayer = ShowNews.toLayer(
	Toaster.pipe(
		Effect.service,
		Effect.map(
			toaster =>
				({ id, news: { title, note, seat, wait } }) =>
					toaster
						.add({ id, title, description: note, type: seatColors[seat] })
						.pipe(Effect.delay(wait)),
		),
	),
)

type Change = {
	readonly before: Option.Option<RoomStage>
	readonly after: RoomStage
	/** The one move between the two views, when they are one version apart. */
	readonly action: Option.Option<LastAction>
	readonly names: Names
}

type Views = {
	readonly old: PlayerView
	readonly next: PlayerView
	readonly action: LastAction
	readonly names: Names
}

/** Both views of a change in play, with the one move that made it. */
const viewsOf = ({ before, after, action, names }: Change): Option.Option<Views> =>
	after.kind === "playing"
		? Option.map(
				Option.all({
					old: Option.flatMap(before, stage =>
						stage.kind === "playing" ? Option.some(stage.view) : Option.none(),
					),
					action,
				}),
				({ old, action }) => ({ old, next: after.view, action, names }),
			)
		: Option.none()

/** What the roll between two views paid, if the change is a roll that was not a seven. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a view and its version are read together, never piped.
export const harvestOf = (change: Change, version: number): Option.Option<typeof Harvest.Type> =>
	viewsOf(change).pipe(
		Option.filter(({ next, action }) => action.kind === "roll" && next.phase.kind === "actions"),
		Option.map(({ old, next }) => ({
			at: version,
			gains: Array.flatMap(next.seats, seat =>
				Array.findFirst(old.seats, ({ id }) => id === seat.id).pipe(
					Option.map(({ handCount }) => ({ seat: seat.id, count: seat.handCount - handCount })),
					Option.filter(({ count }) => count > 0),
					Option.toArray,
				),
			),
		})),
	)

/** The plaque has reached its new holder by now. */
const untilAwarded = 950

type Award = { readonly key: "longestRoad" | "largestArmy"; readonly name: string }

const awards = [
	{ key: "longestRoad", name: "the Longest Road" },
	{ key: "largestArmy", name: "the Largest Army" },
] as const satisfies ReadonlyArray<Award>

const lossNews = ({ old, next, action, names }: Views): Option.Option<News> => {
	const { seat, kind } = action

	const lost = cardsOf(resource => Math.max(0, old.own.hand[resource] - next.own.hand[resource]))

	if (seat === next.own.id || totalOf(lost) === 0) return Option.none()
	const note = `You lost ${formatCards(lost)}.`

	switch (kind) {
		case "move-robber":
		case "choose-victim":
			return Option.some({ title: `${names(seat)} took a card from you`, note, seat, wait: 0 })
		default:
			return Option.none()
	}
}

/** The cards a Monopoly took have landed by now. On a phone the news lies over the hands they cross. */
const untilTaken = 1100

/** A Monopoly touches every hand, so all but its player read what it named and what it took. */
const monopolyNews = ({ old, next, action, names }: Views): Option.Option<News> => {
	const { seat, resource } = action

	const countIn = (view: PlayerView) =>
		Array.findFirst(view.seats, ({ id }) => id === seat).pipe(
			Option.match({ onNone: () => 0, onSome: ({ handCount }) => handCount }),
		)

	return resource.pipe(
		Option.filter(() => action.kind === "play-monopoly" && seat !== next.own.id),
		Option.map(named => {
			const lost = old.own.hand[named] - next.own.hand[named]
			const taken = countIn(next) - countIn(old)
			const others = taken === 0 ? `Nobody had any ${named}.` : `They took ${taken} ${named}.`

			return {
				title: `${names(seat)} played Monopoly`,
				note: lost > 0 ? `You lost ${lost} ${named}.` : others,
				seat,
				wait: untilTaken,
			}
		}),
	)
}

const awardNews = ({ old, next, names }: Views): Option.Option<News> =>
	Array.findFirst(awards, ({ key, name }) =>
		Array.findFirst(
			next.seats,
			seat => seat[key] && !Array.some(old.seats, item => item.id === seat.id && item[key]),
		).pipe(
			Option.map(({ id }) => ({
				title: id === next.own.id ? `You have ${name}` : `${names(id)} has ${name}`,
				note: "It is worth 2 points.",
				seat: id,
				wait: untilAwarded,
			})),
		),
	)

/** A bought card has flown from the pile and turned over in the hand by now. */
const untilDrawn = 850

const drawnNote = (card: DevelopmentCard) =>
	card === "victory-point" ? "Only you can see this point." : "You can play it next turn."

const drawnNews = ({ old, next, action }: Views): Option.Option<News> =>
	action.kind === "buy-development" && action.seat === next.own.id
		? Option.map(boughtCard(old, next), card => ({
				title: `You drew ${developmentWords[card].one}`,
				note: drawnNote(card),
				seat: next.own.id,
				wait: untilDrawn,
			}))
		: Option.none()

type Absence = {
	readonly wasAbsent: ReadonlyArray<SeatId>
	readonly absent: ReadonlyArray<SeatId>
}

type QuietNewsInput = Absence & { readonly stage: RoomStage; readonly names: Names }

/** Whether the game is on: its pieces are being placed, or it is in play and nobody has won. */
const isOn = (stage: RoomStage) =>
	stage.kind === "setup" || (stage.kind === "playing" && Option.isNone(stage.view.winner))

/** A player the room stopped waiting for. It may say so before the bot moves, in a view of the same version. */
export const quietNews = ({
	stage,
	wasAbsent,
	absent,
	names,
}: QuietNewsInput): Option.Option<News> =>
	Array.findFirst(absent, seat => seat !== stage.viewer && !wasAbsent.includes(seat)).pipe(
		Option.filter(() => isOn(stage)),
		Option.map(seat => ({
			title: `${names(seat)} went quiet`,
			note: "A bot plays for them until they are back.",
			seat,
			wait: 0,
		})),
	)

type NewsOfInput = Change & Absence

/** The one piece of news in a change, if any: a second card would only bury the first. */
export const newsOf = ({ wasAbsent, absent, ...change }: NewsOfInput): Option.Option<News> =>
	viewsOf(change).pipe(
		Option.filter(({ next }) => Option.isNone(next.winner)),
		Option.flatMap(views =>
			Option.firstSomeOf([
				lossNews(views),
				monopolyNews(views),
				awardNews(views),
				drawnNews(views),
			]),
		),
		Option.orElse(() =>
			// A first view only says who is away already.
			Option.flatMap(change.before, () =>
				quietNews({ stage: change.after, wasAbsent, absent, names: change.names }),
			),
		),
	)
