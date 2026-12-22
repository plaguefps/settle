import type { LastAction, RoomStage } from "@settle/protocol"
import { type CardVector, SeatId, terrainResource } from "@settle/game-engine"
import { type Board, HexId, Resource } from "@settle/game-model"
import { Array, Option, Schema } from "effect"
import { cardsOf } from "../../lib/cards"

/** Where a card leaves from or lands. */
export const Spot = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("hex"), hex: HexId }),
	Schema.Struct({ kind: Schema.Literal("seat"), seat: SeatId }),
])

export type Spot = typeof Spot.Type

/** One card on its way over the table. Until it lands, the counts at its end leave it out. */
export const Flight = Schema.Struct({
	id: Schema.String,
	card: Resource,
	from: Spot,
	to: Spot,
	/** Milliseconds it waits before it leaves, so cards go one after another. */
	wait: Schema.Int,
})

export type Flight = typeof Flight.Type

type Route = Pick<Flight, "card" | "from" | "to">

/** The dice land and the tiles light up before their cards rise. */
const afterDice = 260

/** Cards leave this far apart, or closer when there are many, so a rich roll takes no longer. */
const apart = 70

const longestWait = 420

type InTurnInput = {
	readonly version: number
	readonly after: number
	readonly routes: ReadonlyArray<Route>
}

const inTurn = ({ version, after, routes }: InTurnInput): ReadonlyArray<Flight> => {
	const gap = Math.min(apart, longestWait / routes.length)

	return Array.map(routes, (route, index) => ({
		...route,
		id: `${version}-${index}`,
		wait: Math.round(after + index * gap),
	}))
}

type PlayStage = Exclude<RoomStage, { kind: "lobby" }>

type Building = {
	readonly vertex: Board["vertices"][number]["id"]
	readonly seat: SeatId
	readonly cards: number
}

const buildingsOf = (stage: PlayStage): ReadonlyArray<Building> =>
	stage.kind === "setup"
		? Array.map(stage.view.settlements, piece => ({ ...piece, cards: 1 }))
		: Array.map(stage.view.buildings, piece => ({
				...piece,
				cards: piece.kind === "city" ? 2 : 1,
			}))

type Hex = Board["hexes"][number]

const claimsOn = (hexes: ReadonlyArray<Hex>, buildings: ReadonlyArray<Building>) =>
	Array.flatMap(hexes, ({ id, face, vertices }): ReadonlyArray<Route> => {
		if (face.terrain === "desert") return []

		const card = terrainResource[face.terrain]
		const beside = Array.filter(buildings, ({ vertex }) => vertices.includes(vertex))

		return Array.flatMap(beside, ({ seat, cards }) =>
			Array.makeBy(cards, () => ({
				card,
				from: { kind: "hex" as const, hex: id },
				to: { kind: "seat" as const, seat },
			})),
		)
	})

/**
 * What the bank paid of what the tiles owe. It pays a resource in full, or what it has left to the
 * one seat owed any, or nobody, so the first cards of each kind are the ones it paid.
 */
const paidOf = (claims: ReadonlyArray<Route>, paid: CardVector) =>
	Array.flatMap(Resource.literals, resource =>
		Array.take(
			Array.filter(claims, ({ card }) => card === resource),
			Math.max(0, paid[resource]),
		),
	)

type FlightsOfInput = {
	readonly before: Option.Option<RoomStage>
	readonly after: RoomStage
	/** The one move between the two views, when they are one version apart. */
	readonly action: Option.Option<LastAction>
	readonly version: number
}

const rolledIn = (stage: PlayStage, action: Option.Option<LastAction>) =>
	stage.kind === "playing" &&
	stage.view.phase.kind === "actions" &&
	Option.exists(action, ({ kind }) => kind === "roll")
		? Option.some(stage.view.phase.dice[0] + stage.view.phase.dice[1])
		: Option.none()

/** The cards the tiles paid between two views: for a roll, or for a second settlement in setup. */
export const flightsOf = ({
	before,
	after,
	action,
	version,
}: FlightsOfInput): ReadonlyArray<Flight> => {
	if (Option.isNone(before) || before.value.kind === "lobby" || after.kind === "lobby") return []

	const old = before.value
	const paid = cardsOf(resource => old.view.bank[resource] - after.view.bank[resource])
	const { hexes } = after.board

	if (old.kind === "setup") {
		const standing = Array.map(old.view.settlements, ({ vertex }) => vertex)

		const placed = Array.filter(buildingsOf(after), ({ vertex }) => !standing.includes(vertex))

		return inTurn({ version, after: 0, routes: paidOf(claimsOn(hexes, placed), paid) })
	}

	return Option.match(rolledIn(after, action), {
		onNone: () => [],
		onSome: number =>
			inTurn({
				version,
				after: afterDice,
				routes: paidOf(
					claimsOn(
						Array.filter(
							hexes,
							({ id, face }) =>
								"number" in face && face.number === number && id !== old.view.robber,
						),
						buildingsOf(after),
					),
					paid,
				),
			}),
	})
}

type Arrivals = { readonly flights: ReadonlyArray<Flight>; readonly seat: SeatId }

/** The cards still on their way to a seat. */
export const arrivingAt = ({ flights, seat }: Arrivals) =>
	Array.filter(flights, ({ to }) => to.kind === "seat" && to.seat === seat)

/** The hand as it lies on the table: without the cards still in the air. */
export const landedHand =
	(arrivals: Arrivals) =>
	(hand: CardVector): CardVector => {
		const arriving = arrivingAt(arrivals)

		return cardsOf(resource =>
			Math.max(0, hand[resource] - Array.filter(arriving, ({ card }) => card === resource).length),
		)
	}
