import { type PlayerView, type TradeOffer, TradeResponse } from "@settle/game-engine"
import { type LastAction, type RoomStage } from "@settle/protocol"
import { Array, Option, Schema } from "effect"
import { offerOf, rollOf, waitsOnViewer } from "../app/events/log"
import { type SoundId } from "./catalog"

type PlayStage = Exclude<RoomStage, { kind: "lobby" }>

const piecesOf = (stage: PlayStage) =>
	stage.kind === "setup"
		? {
				roads: stage.view.roads,
				buildings: Array.map(stage.view.settlements, piece => ({
					...piece,
					kind: "settlement" as const,
				})),
			}
		: { roads: stage.view.roads, buildings: stage.view.buildings }

type PiecesInput = { readonly was: RoomStage; readonly now: PlayStage }

/** The pieces put down between two views. A city is another piece than the settlement it replaced. */
const piecesPlaced = ({ was, now }: PiecesInput): ReadonlyArray<SoundId> => {
	const old = was.kind === "lobby" ? { roads: [], buildings: [] } : piecesOf(was)
	const { roads, buildings } = piecesOf(now)

	const built = Array.filter(
		buildings,
		piece =>
			!Array.some(old.buildings, held => held.vertex === piece.vertex && held.kind === piece.kind),
	)

	const has = (wanted: "settlement" | "city") => Array.some(built, ({ kind }) => kind === wanted)

	return [
		...(has("city") ? (["city-built"] as const) : []),
		...(has("settlement") ? (["settlement-built"] as const) : []),
		...(Array.some(roads, piece => !Array.some(old.roads, held => held.edge === piece.edge))
			? (["road-built"] as const)
			: []),
	]
}

/** The sound of each move that is known by its kind. The views tell what the others did. */
const moveSounds = {
	"buy-development": ["development-bought"],
	"play-knight": ["knight-played"],
	"play-road-building": ["road-building-played"],
	"play-year-of-plenty": ["year-of-plenty-played"],
	"play-monopoly": ["monopoly-played"],
	maritime: ["bank-traded"],
	"confirm-trade": ["trade-completed"],
	"close-trade": ["trade-closed"],
	discard: ["card-discarded"],
	"end-turn": ["turn-ended"],
	build: [],
	"free-road": [],
	roll: [],
	"move-robber": [],
	"choose-victim": [],
	"retry-theft": [],
	"propose-trade": [],
	"respond-trade": [],
	"retry-deck": [],
} as const satisfies Record<LastAction["kind"], ReadonlyArray<SoundId>>

type Change = {
	readonly old: PlayerView
	readonly next: PlayerView
	/** The one move between the two views, or none for a tab that skipped some. */
	readonly action: Option.Option<LastAction>
}

const isKind =
	(...kinds: ReadonlyArray<LastAction["kind"]>) =>
	({ kind }: LastAction) =>
		Array.contains(kinds, kind)

const rolled = ({ old, next }: Change): ReadonlyArray<SoundId> =>
	rollOf(next).pipe(
		Option.filter(
			({ seat }) =>
				old.phase.kind === "awaiting-roll" ||
				(old.phase.kind !== "terminal" && old.phase.seat !== seat),
		),
		Option.match({
			onNone: () => [],
			onSome: ({ dice }) =>
				// A player who must discard hears that it is up to them instead, and a tab that
				// catches up hears where the robber went.
				dice[0] + dice[1] === 7 && next.turn.kind !== "discarding" && old.robber === next.robber
					? ["dice-roll", "robber-out"]
					: ["dice-roll"],
		}),
	)

const robberSounds = ({ old, next, action }: Change): ReadonlyArray<SoundId> => {
	const moved = old.robber !== next.robber

	const stolen =
		Option.exists(action, isKind("move-robber", "choose-victim", "retry-theft")) &&
		Array.some(next.seats, seat =>
			Array.some(old.seats, held => held.id === seat.id && held.handCount > seat.handCount),
		)

	// A Knight brings the robber out as a seven does, and its own sound says so.
	const knighted =
		!moved &&
		Option.isNone(action) &&
		next.phase.kind === "moving-robber" &&
		next.phase.cause === "knight" &&
		old.phase.kind !== "moving-robber"

	return [
		...(knighted ? (["robber-out"] as const) : []),
		...(moved ? (["robber-moved"] as const) : []),
		...(stolen ? (["card-stolen"] as const) : []),
	]
}

const tradeResponseEqual = Schema.toEquivalence(TradeResponse)

const responseSounds = {
	pending: [],
	accepted: ["trade-accepted"],
	declined: ["trade-declined"],
	countered: ["trade-countered"],
} as const satisfies Record<TradeResponse["kind"], ReadonlyArray<SoundId>>

const answered = (old: TradeOffer, next: TradeOffer): ReadonlyArray<SoundId> =>
	Array.flatMap(next.responses, ({ seat, response }) =>
		Array.some(
			old.responses,
			held => held.seat === seat && tradeResponseEqual(held.response, response),
		)
			? []
			: responseSounds[response.kind],
	)

const offerSounds = ({ old, next, action }: Change): ReadonlyArray<SoundId> =>
	Option.match(offerOf(next), {
		// The last seat to decline takes the offer off the table.
		onNone: () => (Option.exists(action, isKind("respond-trade")) ? ["trade-declined"] : []),
		onSome: offer =>
			offerOf(old).pipe(
				Option.filter(held => held.openedRevision === offer.openedRevision),
				Option.match({
					onSome: held => answered(held, offer),
					onNone: () =>
						next.turn.kind === "responding" && next.turn.current.kind === "pending"
							? ["trade-offered"]
							: ["trade-proposed"],
				}),
			),
	})

/** The end of the game, or an award. The win is heard alone where one move brought both. */
const honours = ({ old, next }: Change): ReadonlyArray<SoundId> => {
	if (Option.isSome(next.winner)) return Option.isNone(old.winner) ? ["game-won"] : []

	return Array.some(next.seats, seat =>
		Array.some(
			old.seats,
			held =>
				held.id === seat.id &&
				((!held.longestRoad && seat.longestRoad) || (!held.largestArmy && seat.largestArmy)),
		),
	)
		? ["award-earned"]
		: []
}

const playSounds = (change: Change): ReadonlyArray<SoundId> => [
	...Option.match(change.action, { onNone: () => [], onSome: ({ kind }) => moveSounds[kind] }),
	...rolled(change),
	...robberSounds(change),
	...offerSounds(change),
	...honours(change),
]

type CuesForChangeInput = {
	readonly before: Option.Option<RoomStage>
	readonly after: RoomStage
	readonly action: Option.Option<LastAction>
}

/** Whether the game came to wait on the viewer. An open offer has sounds of its own for that. */
const becameTheirs = (previous: RoomStage, after: PlayStage) => {
	if (waitsOnViewer(previous) || !waitsOnViewer(after)) return false

	if (after.kind !== "playing") return true
	const { kind } = after.view.turn

	return (
		kind !== "responding" &&
		kind !== "offering" &&
		// The turn was theirs before the offer closed too.
		!(previous.kind === "playing" && previous.view.turn.kind === "offering")
	)
}

/**
 * Sound cues to play for the transition from `before` to `after`.
 * Returns `[]` on initial load / rejoin (`before` is `None`) or in the lobby.
 * One move gives two cues at most, in a deterministic order, and none of them twice.
 */
export const cuesForChange = ({
	before,
	after,
	action,
}: CuesForChangeInput): ReadonlyArray<SoundId> => {
	if (Option.isNone(before) || after.kind === "lobby") return []

	const previous = before.value

	const cues: ReadonlyArray<SoundId> = [
		...(previous.kind === "lobby" ? (["game-started"] as const) : []),
		...piecesPlaced({ was: previous, now: after }),
		...(previous.kind === "playing" && after.kind === "playing"
			? playSounds({ old: previous.view, next: after.view, action })
			: []),
	]

	if (!becameTheirs(previous, after)) return Array.dedupe(cues)

	// A turn that ends is heard by the next player as the start of theirs.
	return [...Array.filter(Array.dedupe(cues), cue => cue !== "turn-ended"), "your-turn"]
}
