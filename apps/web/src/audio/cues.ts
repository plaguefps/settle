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

const tradeResponseEqual = Schema.toEquivalence(TradeResponse)

const hasNewCounter = (oldOffer: TradeOffer, nextOffer: TradeOffer) =>
	Array.some(nextOffer.responses, entry => {
		if (entry.response.kind !== "countered") return false

		const previous = Array.findFirst(oldOffer.responses, item => item.seat === entry.seat)

		return !Option.exists(previous, item => tradeResponseEqual(item.response, entry.response))
	})

const gainedBonus = (old: PlayerView, next: PlayerView) =>
	(Option.isNone(old.winner) && Option.isSome(next.winner)) ||
	Array.some(next.seats, nextSeat =>
		Option.exists(
			Array.findFirst(old.seats, seat => seat.id === nextSeat.id),
			oldSeat =>
				(!oldSeat.longestRoad && nextSeat.longestRoad) ||
				(!oldSeat.largestArmy && nextSeat.largestArmy),
		),
	)

type CuesForChangeInput = {
	readonly before: Option.Option<RoomStage>
	readonly after: RoomStage
	readonly action: Option.Option<LastAction>
}

/**
 * Sound cues to play for the transition from `before` to `after`.
 * Returns `[]` on initial load / rejoin (`before` is `None`) or in the lobby.
 * Cues are returned deduplicated in a deterministic order.
 */
export const cuesForChange = ({
	before,
	after,
	action,
}: CuesForChangeInput): ReadonlyArray<SoundId> => {
	if (Option.isNone(before) || after.kind === "lobby") return []

	const previous = before.value
	const cues: Array<SoundId> = []

	const was = previous.kind === "lobby" ? { roads: [], buildings: [] } : piecesOf(previous)

	const now = piecesOf(after)

	if (
		Array.some(
			now.buildings,
			piece =>
				!Array.some(was.buildings, old => old.vertex === piece.vertex && old.kind === piece.kind),
		)
	)
		cues.push("building-built")

	if (Array.some(now.roads, piece => !Array.some(was.roads, old => old.edge === piece.edge)))
		cues.push("road-built")

	if (previous.kind === "playing" && after.kind === "playing") {
		const old = previous.view
		const next = after.view

		const newRoll = rollOf(next).pipe(
			Option.filter(
				({ seat }) =>
					old.phase.kind === "awaiting-roll" ||
					(old.phase.kind !== "terminal" && old.phase.seat !== seat),
			),
		)

		if (Option.isSome(newRoll)) {
			cues.push("dice-roll")

			if (newRoll.value.dice[0] + newRoll.value.dice[1] === 7) cues.push("robber")
		}

		// A Knight brings the robber out as a seven does.
		if (
			next.phase.kind === "moving-robber" &&
			next.phase.cause === "knight" &&
			old.phase.kind !== "moving-robber"
		)
			cues.push("robber")

		if (old.robber !== next.robber) cues.push("move-robber")

		const oldOffer = offerOf(old)
		const nextOffer = offerOf(next)

		// An offer this seat blocks asks nothing of it.
		if (
			next.turn.kind !== "none" &&
			Option.isSome(nextOffer) &&
			(Option.isNone(oldOffer) ||
				oldOffer.value.openedRevision !== nextOffer.value.openedRevision ||
				hasNewCounter(oldOffer.value, nextOffer.value))
		)
			cues.push("trade-offered")

		if (Option.exists(action, ({ kind }) => kind === "confirm-trade" || kind === "maritime"))
			cues.push("trade-completed")

		if (gainedBonus(old, next)) cues.push("bonus-earned")
	}

	if (
		!waitsOnViewer(previous) &&
		waitsOnViewer(after) &&
		!(after.kind === "playing" && after.view.turn.kind === "responding")
	)
		cues.push("your-turn")

	return Array.dedupe(cues)
}
