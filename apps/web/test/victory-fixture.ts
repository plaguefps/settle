import { Game, attemptTurn, projectGame } from "@settle/game-engine"
import { Array, Option } from "effect"
import { purchaseGame } from "./game-fixture"

export const winningRoadPurchase = () => {
	let game = purchaseGame()
	const board = game.board

	while (Array.filter(game.buildings, building => building.seat === "A").length < 4) {
		const vertex = Option.getOrThrow(
			Array.findFirst(
				board.vertices,
				vertex =>
					!Array.some(
						game.buildings,
						building =>
							building.vertex === vertex.id ||
							Array.some(
								board.edges,
								edge =>
									edge.vertices.includes(vertex.id) && edge.vertices.includes(building.vertex),
							),
					) &&
					Array.some(
						board.edges,
						edge =>
							edge.vertices.includes(vertex.id) &&
							!Array.some(game.roads, road => road.edge === edge.id),
					),
			),
		)

		const edge = Option.getOrThrow(
			Array.findFirst(
				board.edges,
				edge =>
					edge.vertices.includes(vertex.id) &&
					!Array.some(game.roads, road => road.edge === edge.id),
			),
		)

		game = Game.make({
			...game,
			buildings: [...game.buildings, { vertex: vertex.id, seat: "A", kind: "city" }],
			roads: [...game.roads, { edge: edge.id, seat: "A" }],
		})
	}

	game = Game.make({
		...game,
		buildings: Array.map(game.buildings, building =>
			building.seat === "A" ? { ...building, kind: "city" } : building,
		),
	})

	while (projectGame({ game: game }).phase.kind !== "terminal") {
		game = Game.make({
			...game,
			seats: Array.map(game.seats, seat => ({
				...seat,
				hand: {
					lumber: seat.id === "A" ? 19 : 0,
					brick: seat.id === "A" ? 19 : 0,
					grain: 0,
					wool: 0,
					ore: 0,
				},
			})),
		})
		const turn = projectGame({ game }).turn

		if (turn.kind !== "actions") throw new Error("Expected fixture actions")

		const candidates = Array.flatMap(turn.builds, attempt => {
			if (attempt.target.kind !== "road") return []
			const result = attemptTurn({ game, attempt })

			return result.kind === "accepted" ? [{ game: result.game, attempt }] : []
		})

		const winning = Array.findFirst(
			candidates,
			candidate => projectGame({ game: candidate.game }).phase.kind === "terminal",
		)

		if (Option.isSome(winning)) return { game, attempt: winning.value.attempt }

		game = Option.getOrThrow(
			Array.head(
				Array.sort(candidates, (a: (typeof candidates)[number], b: (typeof candidates)[number]) => {
					const length = (value: Game) =>
						Option.getOrThrow(
							Array.findFirst(projectGame({ game: value }).seats, seat => seat.id === "A"),
						).roadLength

					return length(b.game) > length(a.game) ? 1 : length(b.game) < length(a.game) ? -1 : 0
				}),
			),
		).game
	}

	throw new Error("Expected a winning road purchase")
}

export const victoryGame = (): Game => {
	const result = attemptTurn(winningRoadPurchase())

	if (result.kind === "rejected") throw new Error(result.reason.kind)

	return result.game
}
