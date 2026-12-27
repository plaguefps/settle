import {
	CardVector,
	type DevelopmentCard,
	type PlayerView,
	type SeatId,
	type SetupView,
	type TradeOffer,
	TradeResponse,
	type TradeTerms,
} from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { type LastAction, type RoomSnapshot, type RoomStage } from "@settle/protocol"
import { Array, Option, Result, Schema } from "effect"
import { buildingKey } from "../../canvas/board-renderer"
import { cardsOf, totalOf } from "../../lib/cards"
import { developmentWords, formatCards, formatCount, nameFor, type Names } from "../../lib/wording"

/** One line of the game log. `id` counts lines from the tab's first, so a line keeps its element. */
export const LogEntry = Schema.Struct({ id: Schema.Int, text: Schema.String })

export type LogEntry = typeof LogEntry.Type

/** How many lines the log keeps. */
export const logLimit = 50

/** Appends `lines` to the log, oldest first. */
export const appendLog = (lines: ReadonlyArray<string>) => (log: ReadonlyArray<LogEntry>) => {
	const next = Option.match(Array.last(log), { onNone: () => 0, onSome: entry => entry.id + 1 })

	return Array.takeRight(
		Array.appendAll(
			log,
			Array.map(lines, (text, index) => ({ id: next + index, text })),
		),
		logLimit,
	)
}

type PlayStage = Exclude<RoomStage, { kind: "lobby" }>

/** The part of a seat's stage that says what it must do. */
type WaitingStage =
	| { readonly kind: "lobby" }
	| { readonly kind: "setup"; readonly view: Pick<SetupView, "progress"> }
	| { readonly kind: "playing"; readonly view: Pick<PlayerView, "turn"> }

/** Whether the game waits on this seat: it must place, roll, act, discard, move the robber, steal, answer a pending offer, or review responses. */
export const waitsOnViewer = (stage: WaitingStage) => {
	if (stage.kind === "setup")
		return stage.view.progress.kind === "settlement" || stage.view.progress.kind === "road"

	if (stage.kind !== "playing") return false

	switch (stage.view.turn.kind) {
		case "none":
		case "unavailable":
			return false
		case "responding":
			return stage.view.turn.current.kind === "pending"
		case "offering":
			return stage.view.turn.confirmations.length > 0
		default:
			return true
	}
}

/** The dice a view shows and the seat that rolled them: the active seat, after its roll. */
export const rollOf = ({ phase }: PlayerView) =>
	phase.kind === "actions" || phase.kind === "discarding"
		? Option.some({ seat: phase.seat, dice: phase.dice })
		: (phase.kind === "moving-robber" || phase.kind === "choosing-victim") &&
			  phase.timing.kind === "after-roll"
			? Option.some({ seat: phase.seat, dice: phase.timing.dice })
			: Option.none()

const piecesOf = (stage: PlayStage): StagePieces =>
	stage.kind === "setup"
		? {
				roads: stage.view.roads,
				buildings: Array.map(stage.view.settlements, piece => ({ ...piece, kind: "settlement" })),
			}
		: { roads: stage.view.roads, buildings: stage.view.buildings }

type StagePieces = Pick<PlayerView, "roads" | "buildings">

/** What stands on `now` that did not on `was`. A city is another piece than the settlement it replaced. */
const addedTo = (was: StagePieces, now: StagePieces): StagePieces => ({
	roads: Array.filter(now.roads, piece => !Array.some(was.roads, old => old.edge === piece.edge)),
	buildings: Array.filter(
		now.buildings,
		piece =>
			!Array.some(was.buildings, old => old.vertex === piece.vertex && old.kind === piece.kind),
	),
})

type PlacedInput = { readonly before: RoomStage; readonly after: RoomStage }

/** The keys of the pieces put down between two views of a game, as the board names them. */
export const placedKeys = ({ before, after }: PlacedInput): ReadonlyArray<string> => {
	if (before.kind === "lobby" || after.kind === "lobby") return []
	const { roads, buildings } = addedTo(piecesOf(before), piecesOf(after))

	return [...Array.map(roads, ({ edge }) => edge), ...Array.map(buildings, buildingKey)]
}

const playStage = (stage: Option.Option<RoomStage>) =>
	Option.filter(stage, (stage): stage is PlayStage => stage.kind !== "lobby")

const playerOf = (stage: RoomStage) =>
	stage.kind === "playing" ? Option.some(stage.view) : Option.none()

export const offerOf = (view: PlayerView) =>
	view.phase.kind === "actions" ? view.phase.offer : Option.none<TradeOffer>()

const tradeResponseEqual = Schema.toEquivalence(TradeResponse)

type Trade = { readonly partner: SeatId; readonly terms: TradeTerms }

/** The trade a `confirm-trade` made of `offer`: with whom, and on the offer's terms or their counter's. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- an offer and the move that closed it are read together, never piped.
export const tradeOf = (offer: TradeOffer, action: LastAction): Option.Option<Trade> =>
	Array.findFirst(offer.responses, ({ seat }) => Option.contains(action.partner, seat)).pipe(
		Option.flatMap(({ seat: partner, response }) => {
			switch (response.kind) {
				case "accepted":
					return Option.some({ partner, terms: offer.terms })
				case "countered":
					return Option.some({ partner, terms: response.terms })
				default:
					return Option.none()
			}
		}),
	)

const confirmLine = ({ viewer, names }: Change, offer: TradeOffer, action: LastAction) => {
	const name = nameFor(viewer, names)

	return Option.match(tradeOf(offer, action), {
		// A room from before trades named their partner.
		onNone: () => `${name(action.seat)} completed the trade`,
		onSome: ({ partner, terms }) =>
			`${name(offer.from)} traded ${formatCards(terms.give)} for ${formatCards(terms.receive)} with ${partner === viewer ? "you" : name(partner)}`,
	})
}

const responseLine = (
	name: (seat: SeatId) => string,
	seat: SeatId,
	response: TradeResponse,
): Option.Option<string> => {
	switch (response.kind) {
		case "pending":
			return Option.none()
		case "accepted":
			return Option.some(`${name(seat)} accepted the offer`)
		case "declined":
			return Option.some(`${name(seat)} declined`)
		case "countered":
			return Option.some(
				`${name(seat)} countered: ${formatCards(response.terms.give)} for ${formatCards(response.terms.receive)}`,
			)
	}
}

/** What a hand or the bank gained from `before` to `after`, or lost with the two swapped. */
const gained = (before: CardVector, after: CardVector) => {
	const cards = cardsOf(resource => Math.max(0, after[resource] - before[resource]))

	return totalOf(cards) > 0 ? Option.some(formatCards(cards)) : Option.none()
}

const gainLines = (before: CardVector, after: CardVector) =>
	gained(before, after).pipe(
		Option.map(cards => `You got ${cards}`),
		Option.toArray,
	)

/** A change between two views in play, as the viewer's log tells it. */
type Change = {
	readonly old: PlayerView
	readonly next: PlayerView
	readonly viewer: SeatId
	/** The seats away from the table, which a bot plays. */
	readonly absent: ReadonlyArray<SeatId>
	readonly names: Names
}

/** Offers and their live responses are public: new offers, response updates, and closures are logged. */
const offerLines = (change: Change, action: Option.Option<LastAction>) => {
	const { old, next, viewer, absent, names } = change
	const name = nameFor(viewer, names)
	const before = offerOf(old)

	return Option.match(offerOf(next), {
		onNone: () =>
			Option.match(before, {
				onNone: () => [],
				onSome: prev =>
					action.pipe(
						Option.match({
							onNone: () => ["The offer closed"],
							onSome: last => {
								const { seat, kind, auto } = last

								switch (kind) {
									case "confirm-trade":
										return [confirmLine(change, prev, last)]
									case "respond-trade":
										return [`${name(seat)} declined`, "Everyone declined the offer"]
									case "close-trade":
										return [
											auto && !absent.includes(seat)
												? "The offer ran out of time"
												: `${name(seat)} cancelled the offer`,
										]
									default:
										return ["The offer closed"]
								}
							},
						}),
					),
			}),
		onSome: offer =>
			Option.match(before, {
				onNone: () => [
					`${name(offer.from)} offered ${formatCards(offer.terms.give)} for ${formatCards(offer.terms.receive)}`,
				],
				onSome: prev =>
					prev.openedRevision !== offer.openedRevision
						? [
								`${name(offer.from)} offered ${formatCards(offer.terms.give)} for ${formatCards(offer.terms.receive)}`,
							]
						: Array.flatMap(offer.responses, entry => {
								const previous = Array.findFirst(prev.responses, item => item.seat === entry.seat)

								if (
									Option.exists(previous, item => tradeResponseEqual(item.response, entry.response))
								)
									return []

								return Option.toArray(responseLine(name, entry.seat, entry.response))
							}),
			}),
	})
}

const handCounts = (view: PlayerView) =>
	Array.map(view.seats, seat => ({ id: seat.id, count: seat.handCount }))

/**
 * Discards and thefts are public as counts. Only the thief and its victim learn
 * which card moved, each from its own hand.
 */
const countLines = ({ old, next, viewer, names }: Change) => {
	const name = nameFor(viewer, names)
	const before = handCounts(old)

	const changes = Array.filterMap(handCounts(next), seat =>
		Option.match(
			Array.findFirst(before, previous => previous.id === seat.id),
			{
				onNone: () => Result.failVoid,
				onSome: previous =>
					previous.count === seat.count
						? Result.failVoid
						: Result.succeed({ id: seat.id, delta: seat.count - previous.count }),
			},
		),
	)

	if (old.phase.kind === "discarding")
		return Array.map(
			Array.filter(changes, change => change.delta < 0),
			change => `${name(change.id)} discarded ${formatCount("card")(-change.delta)}`,
		)

	// The robber steals as it moves where there is nobody to choose between.
	if (old.phase.kind === "choosing-victim" || old.phase.kind === "moving-robber") {
		const thief = old.phase.seat

		return Array.findFirst(changes, change => change.delta === -1).pipe(
			Option.map(({ id: victim }) => {
				const moved =
					thief === viewer
						? gained(old.own.hand, next.own.hand)
						: victim === viewer
							? gained(next.own.hand, old.own.hand)
							: Option.none()

				const card = Option.getOrElse(moved, () => "a card")

				return `${name(thief)} stole ${card} from ${victim === viewer ? "you" : name(victim)}`
			}),
			Option.toArray,
		)
	}

	return []
}

const heldCards = ({ own: { development } }: PlayerView) =>
	Array.appendAll(development.ready, development.new)

/** The card the viewer holds now and did not before, which only its own views name. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- compares the views before and after, in that order.
export const boughtCard = (old: PlayerView, next: PlayerView): Option.Option<DevelopmentCard> => {
	const count = (view: PlayerView, kind: DevelopmentCard) =>
		Array.filter(heldCards(view), card => card === kind).length

	return Array.findFirst(heldCards(next), kind => count(next, kind) > count(old, kind))
}

const cardKinds = {
	"play-knight": "knight",
	"play-road-building": "road-building",
	"play-monopoly": "monopoly",
	"play-year-of-plenty": "year-of-plenty",
} as const

/**
 * Lines for a purchase, a played card or a bank exchange. Only the buyer reads
 * which card it bought. An exchange reads its counts from the public bank.
 */
const actionLines = (
	{ old, next, viewer, names }: Change,
	{ seat, kind, resource }: LastAction,
) => {
	const name = nameFor(viewer, names)

	switch (kind) {
		case "buy-development":
			return [
				`${name(seat)} bought ${
					seat === viewer
						? Option.match(boughtCard(old, next), {
								onNone: () => "a development card",
								onSome: card => developmentWords[card].one,
							})
						: "a development card"
				}`,
			]
		case "play-knight":
		case "play-road-building":
		case "play-monopoly":
		case "play-year-of-plenty":
			return [
				`${name(seat)} played ${developmentWords[cardKinds[kind]].one}${Option.match(resource, {
					onNone: () => "",
					onSome: named => ` on ${named}`,
				})}`,
				...gainLines(old.own.hand, next.own.hand),
				// Only a Monopoly takes cards, and it takes every one of its resource.
				...Array.map(
					Array.filter(
						Resource.literals,
						resource => next.own.hand[resource] < old.own.hand[resource],
					),
					resource => `${name(seat)} took all your ${resource} (${old.own.hand[resource]})`,
				),
			]
		case "maritime":
			return Option.all([gained(old.bank, next.bank), gained(next.bank, old.bank)]).pipe(
				Option.map(
					([give, receive]) => `${name(seat)} traded ${give} for ${receive} with the bank`,
				),
				Option.toArray,
			)
		default:
			return []
	}
}

const rollLines = ({ old, next, viewer, names }: Change, action: Option.Option<LastAction>) =>
	rollOf(next).pipe(
		// The roll is new when the held view still awaited a roll, or showed another seat's turn: a tab
		// catching up over skipped views names the seat that rolled, not the one that was due.
		Option.filter(
			({ seat }) =>
				old.phase.kind === "awaiting-roll" ||
				(old.phase.kind !== "terminal" && old.phase.seat !== seat),
		),
		Option.match({
			onNone: () => [],
			onSome: ({ seat, dice }) => [
				`${nameFor(viewer, names)(seat)} rolled ${dice[0] + dice[1]}`,
				...(Option.exists(action, ({ kind }) => kind === "roll")
					? gainLines(old.own.hand, next.own.hand)
					: []),
			],
		}),
	)

const turnLines = (change: Change, action: Option.Option<LastAction>) => {
	const { old, next, viewer, names } = change
	const name = nameFor(viewer, names)

	return [
		...Option.match(action, { onNone: () => [], onSome: action => actionLines(change, action) }),
		// It moves before it steals.
		...(old.robber !== next.robber
			? ["seat" in next.phase ? `${name(next.phase.seat)} moved the robber` : "The robber moved"]
			: []),
		...countLines(change),
		...rollLines(change, action),
		...offerLines(change, action),
		...next.winner.pipe(
			Option.filter(() => Option.isNone(old.winner)),
			Option.map(winner => `${name(winner.seat)} won with ${winner.total} points`),
			Option.toArray,
		),
	]
}

/**
 * Says that the room made this move: the seat's clock ran out, or its player
 * is away and a bot plays it. An offer that ran out says so in its own line.
 */
const markAuto =
	(
		{ viewer, absent, names }: Pick<Change, "viewer" | "absent" | "names">,
		action: Option.Option<LastAction>,
	) =>
	(lines: ReadonlyArray<string>): ReadonlyArray<string> =>
		action.pipe(
			Option.filter(({ auto }) => auto),
			Option.match({
				onNone: () => lines,
				onSome: ({ seat, kind }) => {
					const away = absent.includes(seat)

					if (kind === "close-trade" && !away) return lines

					return Option.match(Array.head(lines), {
						// A bot ending an away seat's turn is no news; the next seat's roll follows.
						onNone: () => (away ? [] : [`${nameFor(viewer, names)(seat)} ran out of time`]),
						onSome: first => [
							`${first} (${away ? "played by a bot" : "ran out of time"})`,
							...Array.drop(lines, 1),
						],
					})
				},
			}),
		)

type AbsenceLinesInput = {
	readonly viewer: SeatId
	readonly before: ReadonlyArray<SeatId>
	readonly after: ReadonlyArray<SeatId>
	readonly names: Names
}

/** Seats that went away or came back since the held view. */
export const absenceLines = ({ viewer, before, after, names }: AbsenceLinesInput) => [
	...Array.map(
		Array.filter(after, seat => !before.includes(seat)),
		seat => `${nameFor(viewer, names)(seat)} became inactive; a bot plays for now`,
	),
	...Array.map(
		Array.filter(before, seat => !after.includes(seat)),
		seat => `${nameFor(viewer, names)(seat)} came back`,
	),
]

type DescribeChangeInput = {
	readonly before: Option.Option<RoomStage>
	readonly after: RoomStage
	readonly action: Option.Option<LastAction>
	/** The seats absent in the room's snapshot for `after`. */
	readonly absent: RoomSnapshot["absent"]
	readonly names: Names
}

/**
 * The log lines for the change between two views of the same room, in the
 * words of the seat that holds them. `action` is the room's last accepted
 * action, given only when `after` is exactly one room version newer than
 * `before`, so it describes that change. No line names a place on the board.
 */
export const describeChange = ({
	before,
	after,
	action,
	absent,
	names,
}: DescribeChangeInput): ReadonlyArray<string> => {
	if (after.kind === "lobby") return []

	const viewer = after.viewer
	const name = nameFor(viewer, names)
	const played = playStage(before)

	const was = Option.match(played, {
		onNone: () => ({ roads: [], buildings: [] }),
		onSome: piecesOf,
	})

	const added = addedTo(was, piecesOf(after))

	const built = [
		...Array.map(added.buildings, piece => `${name(piece.seat)} built a ${piece.kind}`),
		...Array.map(added.roads, piece => `${name(piece.seat)} built a road`),
	]

	const turn = Option.match(Option.all([Option.flatMap(before, playerOf), playerOf(after)]), {
		// The second settlement of setup pays its owner at once.
		onNone: () =>
			Option.match(played, {
				onNone: () => [],
				onSome: old => gainLines(old.view.own.hand, after.view.own.hand),
			}),
		onSome: ([old, next]) => turnLines({ old, next, viewer, absent, names }, action),
	})

	return [
		...(Option.exists(before, view => view.kind === "lobby") ? ["The game started"] : []),
		...markAuto({ viewer, absent, names }, action)([...built, ...turn]),
	]
}
