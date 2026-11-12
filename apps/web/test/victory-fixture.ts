import { Game, attemptTurn, projectGame } from "@settle/game-engine"
import { Array, Option } from "effect"
import { purchaseGame } from "./game-fixture"

export const victoryGame = (): Game => {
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

	while (game.phase.kind !== "terminal") {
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

			return result.kind === "accepted" ? [result.game] : []
		})

		game = Option.getOrThrow(
			Array.head(
				Array.sort(candidates, (a: Game, b: Game) => {
					const length = (value: Game) =>
						Option.getOrThrow(
							Array.findFirst(projectGame({ game: value }).seats, seat => seat.id === "A"),
						).roadLength

					return length(b) > length(a) ? 1 : length(b) < length(a) ? -1 : 0
				}),
			),
		)
	}

	return game
}
