import {
	CardVector,
	Dice,
	DevelopmentCard,
	type PlayerView,
	SeatId,
	type SetupView,
	type TradeOffer,
	TradeResponse,
	type TradeTerms,
} from "@settle/game-engine"
import { type Resource } from "@settle/game-model"
import { type LastAction, type RoomSnapshot, type RoomStage } from "@settle/protocol"
import { Array, Option, Predicate, Result, Schema } from "effect"
import { buildingKey } from "../../canvas/board-renderer"
import { cardsOf, totalOf } from "../../lib/cards"
import { developmentWords, formatCards, formatCount, type Names } from "../../lib/wording"
import { BuildKind } from "../message"
import { type PlayStage, yieldOf } from "./payout"

export const AwardCard = Schema.Literals(["longest-road", "largest-army"])

export type AwardCard = typeof AwardCard.Type

/** One word or thing in a line of the log. The page draws each, and a screen reader hears its words. */
export const LogPart = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("text"), text: Schema.String }),
	Schema.Struct({ kind: Schema.Literal("seat"), seat: SeatId }),
	Schema.Struct({ kind: Schema.Literal("cards"), cards: CardVector }),
	/** Resource cards this viewer may not name. */
	Schema.Struct({ kind: Schema.Literal("hidden"), count: Schema.Int }),
	/** A piece in the paint of `seat`. */
	Schema.Struct({ kind: Schema.Literal("piece"), piece: BuildKind, seat: SeatId }),
	Schema.Struct({
		kind: Schema.Literal("development"),
		card: Schema.Literals([...DevelopmentCard.literals, "unknown"]),
	}),
	Schema.Struct({ kind: Schema.Literal("dice"), dice: Dice }),
	Schema.Struct({ kind: Schema.Literal("robber") }),
	Schema.Struct({ kind: Schema.Literal("award"), award: AwardCard }),
])

export type LogPart = typeof LogPart.Type

/** What one line says, in order. */
export type LogLine = ReadonlyArray<LogPart>

/** One line of the game log. `id` counts lines from the tab's first, so a line keeps its element. */
export const LogEntry = Schema.Struct({ id: Schema.Int, parts: Schema.Array(LogPart) })

export type LogEntry = typeof LogEntry.Type

/** A line of the log. A string is plain words. */
export const line = (...parts: ReadonlyArray<LogPart | string>): LogLine =>
	Array.map(parts, part => (Predicate.isString(part) ? { kind: "text", text: part } : part))

const by = (seat: SeatId) => ({ kind: "seat", seat }) as const

const bundle = (cards: CardVector) => ({ kind: "cards", cards }) as const

const awardNames = {
	"longest-road": "the Longest Road",
	"largest-army": "the Largest Army",
} as const satisfies Record<AwardCard, string>

const pieceNames = {
	road: "Road",
	settlement: "Settlement",
	city: "City",
} as const satisfies Record<BuildKind, string>

/** What a part is called. `names` calls each seat as the subject of a sentence. */
export const partText =
	(names: Names) =>
	(part: LogPart, index: number): string => {
		switch (part.kind) {
			case "text":
				return part.text
			case "seat": {
				const name = names(part.seat)

				return index > 0 && name === "You" ? "you" : name
			}

			case "cards":
				return formatCards(part.cards)
			case "hidden":
				return part.count === 1 ? "a card" : formatCount("card")(part.count)
			case "piece":
				return pieceNames[part.piece]
			case "development":
				return part.card === "unknown" ? "a development card" : developmentWords[part.card].one
			case "dice":
				return String(part.dice[0] + part.dice[1])
			case "robber":
				return "the robber"
			case "award":
				return awardNames[part.award]
		}
	}

/** A line as a plain sentence. */
export const lineText = (names: Names) => (parts: LogLine) =>
	Array.join(Array.map(parts, partText(names)), " ")

/** How many lines the log keeps. */
export const logLimit = 50

/** Appends `lines` to the log, oldest first. */
export const appendLog = (lines: ReadonlyArray<LogLine>) => (log: ReadonlyArray<LogEntry>) => {
	const next = Option.match(Array.last(log), { onNone: () => 0, onSome: entry => entry.id + 1 })

	return Array.takeRight(
		Array.appendAll(
			log,
			Array.map(lines, (parts, index) => ({ id: next + index, parts })),
		),
		logLimit,
	)
}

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

const confirmLine = (offer: TradeOffer, action: LastAction) =>
	Option.match(tradeOf(offer, action), {
		// A room from before trades named their partner.
		onNone: () => line(by(action.seat), "completed the trade"),
		onSome: ({ partner, terms }) =>
			line(
				by(offer.from),
				"traded",
				bundle(terms.give),
				"for",
				bundle(terms.receive),
				"with",
				by(partner),
			),
	})

const responseLine = (seat: SeatId, response: TradeResponse): Option.Option<LogLine> => {
	switch (response.kind) {
		case "pending":
			return Option.none()
		case "accepted":
			return Option.some(line(by(seat), "accepted the offer"))
		case "declined":
			return Option.some(line(by(seat), "declined"))
		case "countered":
			return Option.some(
				line(
					by(seat),
					"countered:",
					bundle(response.terms.give),
					"for",
					bundle(response.terms.receive),
				),
			)
	}
}

const offerLine = ({ from, terms }: TradeOffer) =>
	line(by(from), "offered", bundle(terms.give), "for", bundle(terms.receive))

/** What a hand gained from `before` to `after`, or lost with the two swapped. */
const gained = (before: CardVector, after: CardVector) =>
	Option.some(cardsOf(resource => Math.max(0, after[resource] - before[resource]))).pipe(
		Option.filter(cards => totalOf(cards) > 0),
	)

/** What the tiles paid each seat, in roster order. */
const yieldLines = (change: Parameters<typeof yieldOf>[0]) => {
	const paid = yieldOf(change)

	return Array.map(
		Array.filter(SeatId.literals, id => Array.some(paid, ({ seat }) => seat === id)),
		id =>
			line(
				by(id),
				"got",
				bundle(
					cardsOf(
						resource =>
							Array.filter(paid, ({ seat, card }) => seat === id && card === resource).length,
					),
				),
			),
	)
}

/** A change between two views in play, as the viewer's log tells it. */
type Change = {
	readonly old: PlayerView
	readonly next: PlayerView
	readonly viewer: SeatId
	/** The seats away from the table, which a bot plays. */
	readonly absent: ReadonlyArray<SeatId>
}

/** Offers and their live responses are public: new offers, response updates, and closures are logged. */
const offerLines = (
	{ old, next, absent }: Change,
	action: Option.Option<LastAction>,
): ReadonlyArray<LogLine> => {
	const before = offerOf(old)

	return Option.match(offerOf(next), {
		onNone: () =>
			Option.match(before, {
				onNone: () => [],
				onSome: prev =>
					action.pipe(
						Option.match({
							onNone: () => [line("The offer closed")],
							onSome: last => {
								const { seat, kind, auto } = last

								switch (kind) {
									case "confirm-trade":
										return [confirmLine(prev, last)]
									case "respond-trade":
										return [line(by(seat), "declined"), line("Everyone declined the offer")]
									case "close-trade":
										return [
											auto && !absent.includes(seat)
												? line("The offer ran out of time")
												: line(by(seat), "cancelled the offer"),
										]
									default:
										return [line("The offer closed")]
								}
							},
						}),
					),
			}),
		onSome: offer =>
			Option.match(before, {
				onNone: () => [offerLine(offer)],
				onSome: prev =>
					prev.openedRevision !== offer.openedRevision
						? [offerLine(offer)]
						: Array.flatMap(offer.responses, entry => {
								const previous = Array.findFirst(prev.responses, item => item.seat === entry.seat)

								if (
									Option.exists(previous, item => tradeResponseEqual(item.response, entry.response))
								)
									return []

								return Option.toArray(responseLine(entry.seat, entry.response))
							}),
			}),
	})
}

const handCounts = (view: PlayerView) =>
	Array.map(view.seats, seat => ({ id: seat.id, count: seat.handCount }))

/** The seats whose card count changed, and by how many. */
const countChanges = ({ old, next }: Pick<Change, "old" | "next">) => {
	const before = handCounts(old)

	return Array.filterMap(handCounts(next), seat =>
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
}

/**
 * Discards and thefts are public as counts. Only the thief and its victim learn
 * which card moved, each from its own hand.
 */
const countLines = ({ old, next, viewer }: Change): ReadonlyArray<LogLine> => {
	const changes = countChanges({ old, next })

	if (old.phase.kind === "discarding")
		return Array.map(
			Array.filter(changes, change => change.delta < 0),
			({ id, delta }) => line(by(id), "discarded", { kind: "hidden", count: -delta }),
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

				return line(
					by(thief),
					"stole",
					Option.match(moved, {
						onNone: () => ({ kind: "hidden", count: 1 }) as const,
						onSome: bundle,
					}),
					"from",
					by(victim),
				)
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

/** What a Monopoly took from each hand. It names its resource aloud, and every hand's count is public. */
const monopolyLines = ({ old, next }: Change, seat: SeatId, resource: Resource) =>
	Array.map(
		Array.filter(countChanges({ old, next }), ({ id, delta }) => id !== seat && delta < 0),
		({ id, delta }) =>
			line(
				by(seat),
				"took",
				bundle(cardsOf(each => (each === resource ? -delta : 0))),
				"from",
				by(id),
			),
	)

/**
 * Lines for a purchase, a played card or a bank exchange. Only the buyer reads
 * which card it bought.
 */
const actionLines = (
	change: Change,
	{ seat, kind, resource, exchange }: LastAction,
): ReadonlyArray<LogLine> => {
	const { old, next, viewer } = change

	switch (kind) {
		case "buy-development":
			return [
				line(by(seat), "bought", {
					kind: "development",
					card: Option.getOrElse(
						seat === viewer ? boughtCard(old, next) : Option.none(),
						() => "unknown" as const,
					),
				}),
			]
		case "play-knight":
		case "play-road-building":
		case "play-monopoly":
		case "play-year-of-plenty":
			return [
				line(
					by(seat),
					"played",
					{ kind: "development", card: cardKinds[kind] },
					...Option.match(resource, { onNone: () => [], onSome: named => [`on ${named}`] }),
				),
				...Option.match(resource, {
					onNone: () => [],
					onSome: named => monopolyLines(change, seat, named),
				}),
				// What a Year of Plenty took from the bank.
				...Option.match(exchange, {
					onNone: () => [],
					onSome: ({ receive }) => [line(by(seat), "got", bundle(receive))],
				}),
			]
		case "maritime":
			return exchange.pipe(
				Option.map(({ give, receive }) =>
					line(by(seat), "traded", bundle(give), "for", bundle(receive), "with the bank"),
				),
				Option.toArray,
			)
		default:
			return []
	}
}

const rollLines = ({ old, next }: Change) =>
	rollOf(next).pipe(
		// The roll is new when the held view still awaited a roll, or showed another seat's turn: a tab
		// catching up over skipped views names the seat that rolled, not the one that was due.
		Option.filter(
			({ seat }) =>
				old.phase.kind === "awaiting-roll" ||
				(old.phase.kind !== "terminal" && old.phase.seat !== seat),
		),
		Option.map(({ seat, dice }) => line(by(seat), "rolled", { kind: "dice", dice })),
		Option.toArray,
	)

const awards = [
	{ award: "longest-road", key: "longestRoad" },
	{ award: "largest-army", key: "largestArmy" },
] as const

/** Who won an award, or lost it to nobody. */
const awardLines = ({ old, next }: Change) =>
	Array.flatMap(awards, ({ award, key }) => {
		const holder = ({ seats }: PlayerView) => Array.findFirst(seats, seat => seat[key])

		return Option.match(holder(next), {
			onNone: () =>
				holder(old).pipe(
					Option.map(({ id }) => line(by(id), "lost", { kind: "award", award })),
					Option.toArray,
				),
			onSome: ({ id }) =>
				Option.exists(holder(old), held => held.id === id)
					? []
					: [line(by(id), "won", { kind: "award", award })],
		})
	})

const turnLines = (change: Change, action: Option.Option<LastAction>): ReadonlyArray<LogLine> => {
	const { old, next } = change

	return [
		...Option.match(action, { onNone: () => [], onSome: action => actionLines(change, action) }),
		// It moves before it steals.
		...(old.robber !== next.robber
			? [
					"seat" in next.phase
						? line(by(next.phase.seat), "moved", { kind: "robber" })
						: line("The robber moved"),
				]
			: []),
		...countLines(change),
		...rollLines(change),
		...offerLines(change, action),
		...awardLines(change),
		...next.winner.pipe(
			Option.filter(() => Option.isNone(old.winner)),
			Option.map(winner => line(by(winner.seat), `won with ${winner.total} points`)),
			Option.toArray,
		),
	]
}

/**
 * Says that the room made this move: the seat's clock ran out, or its player
 * is away and a bot plays it. An offer that ran out says so in its own line.
 */
const markAuto =
	(absent: ReadonlyArray<SeatId>, action: Option.Option<LastAction>) =>
	(lines: ReadonlyArray<LogLine>): ReadonlyArray<LogLine> =>
		action.pipe(
			Option.filter(({ auto }) => auto),
			Option.match({
				onNone: () => lines,
				onSome: ({ seat, kind }) => {
					const away = absent.includes(seat)

					if (kind === "close-trade" && !away) return lines

					return Option.match(Array.head(lines), {
						// A bot ending an away seat's turn is no news; the next seat's roll follows.
						onNone: () => (away ? [] : [line(by(seat), "ran out of time")]),
						onSome: first => [
							[...first, ...line(away ? "(played by a bot)" : "(ran out of time)")],
							...Array.drop(lines, 1),
						],
					})
				},
			}),
		)

type AbsenceLinesInput = {
	readonly before: ReadonlyArray<SeatId>
	readonly after: ReadonlyArray<SeatId>
}

/** Seats that went away or came back since the held view. */
export const absenceLines = ({ before, after }: AbsenceLinesInput) => [
	...Array.map(
		Array.filter(after, seat => !before.includes(seat)),
		seat => line(by(seat), "became inactive; a bot plays for now"),
	),
	...Array.map(
		Array.filter(before, seat => !after.includes(seat)),
		seat => line(by(seat), "came back"),
	),
]

type DescribeChangeInput = {
	readonly before: Option.Option<RoomStage>
	readonly after: RoomStage
	readonly action: Option.Option<LastAction>
	/** The seats absent in the room's snapshot for `after`. */
	readonly absent: RoomSnapshot["absent"]
}

/**
 * The log lines for the change between two views of the same room, with what
 * the seat that holds them may know. `action` is the room's last accepted
 * action, given only when `after` is exactly one room version newer than
 * `before`, so it describes that change. No line names a place on the board.
 */
export const describeChange = ({
	before,
	after,
	action,
	absent,
}: DescribeChangeInput): ReadonlyArray<LogLine> => {
	if (after.kind === "lobby") return []

	const was = before.pipe(
		playStage,
		Option.match({ onNone: () => ({ roads: [], buildings: [] }), onSome: piecesOf }),
	)

	const added = addedTo(was, piecesOf(after))

	const built = [
		...Array.map(added.buildings, ({ seat, kind }) =>
			line(by(seat), kind === "city" ? "built a" : "placed a", {
				kind: "piece",
				piece: kind,
				seat,
			}),
		),
		...Array.map(added.roads, ({ seat }) =>
			line(by(seat), "placed a", { kind: "piece", piece: "road", seat }),
		),
	]

	const turn = Option.match(Option.all([Option.flatMap(before, playerOf), playerOf(after)]), {
		onNone: () => [],
		onSome: ([old, next]) => turnLines({ old, next, viewer: after.viewer, absent }, action),
	})

	return [
		...(Option.exists(before, view => view.kind === "lobby") ? [line("The game started")] : []),
		...markAuto(absent, action)([...built, ...turn, ...yieldLines({ before, after, action })]),
	]
}
