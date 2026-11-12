import type { BoardAttempt } from "../src/board-renderer"
import { attemptTurn, projectGame, projectLocalDevelopment } from "@settle/game-engine"
import { Array, Option } from "effect"
import { EventBoundary, FederatedPointerEvent, Texture } from "pixi.js"
import { makeBoardScene } from "../src/board-scene"
import { gamePieces } from "../src/session-view"
import { developmentGame } from "./development-fixture"

export const verifyFreeRoadGestures = () => {
	const game = developmentGame({ card: "road-building", beforeRoll: true })
	const local = Option.getOrThrow(projectLocalDevelopment({ game, seat: "A" }))
	const play = Option.getOrThrow(Array.head(local.plays))
	const committed = attemptTurn({ game, attempt: play })

	if (committed.kind !== "accepted") throw new Error("Expected Road Building")
	const first = gamePieces({ game: projectGame({ game: committed.game }), kind: "road" })

	const captured = Option.getOrThrow(
		Array.findFirst(first.targets, candidate => {
			if (candidate.kind !== "free-road") return false
			const result = attemptTurn({ game: committed.game, attempt: candidate.attempt })

			if (result.kind !== "accepted") return false
			const targets = gamePieces({ game: projectGame({ game: result.game }), kind: "road" }).targets

			return Array.some(
				targets,
				target =>
					target.kind === "free-road" &&
					!Array.some(
						first.targets,
						previous =>
							previous.kind === "free-road" && previous.attempt.edge === target.attempt.edge,
					),
			)
		}),
	)

	if (captured.kind !== "free-road") throw new Error("Expected free road")
	const placed = attemptTurn({ game: committed.game, attempt: captured.attempt })

	if (placed.kind !== "accepted") throw new Error("Expected first road")
	const second = gamePieces({ game: projectGame({ game: placed.game }), kind: "road" })
	const pieces = { road: Texture.WHITE, settlement: Texture.WHITE, city: Texture.WHITE }
	const attempts: BoardAttempt[] = []

	const make = () =>
		makeBoardScene({
			tileTextures: {
				forest: Texture.WHITE,
				pasture: Texture.WHITE,
				fields: Texture.WHITE,
				hills: Texture.WHITE,
				mountains: Texture.WHITE,
				desert: Texture.WHITE,
			},
			robberTexture: Texture.WHITE,
			pieceTextures: { red: pieces, blue: pieces, orange: pieces, white: pieces },
			attempted: attempt => attempts.push(attempt),
		})

	const scene = make()
	const skipped = make()
	const receipts: string[] = []

	const check = (condition: boolean, receipt: string) => {
		if (!condition) throw new Error(receipt)
		receipts.push(receipt)
	}

	try {
		scene.present(game.board, false, first)

		const target = Option.getOrThrow(
			Array.findFirst(
				scene.pieces.targets.children,
				target => target.label === captured.attempt.edge,
			),
		)

		const event = new FederatedPointerEvent(new EventBoundary(scene.root))

		event.button = 0
		event.pointerId = 31
		target.emit("pointerdown", event)
		scene.present(structuredClone(game.board), false, structuredClone(first))
		target.emit("pointerup", event)
		check(
			attempts.length === 1 && attempts[0] === captured,
			"equal clones preserve the captured free-road attempt",
		)
		target.emit("pointerdown", event)
		scene.present(game.board, false, second)
		Array.getUnsafe(scene.pieces.targets.children, 0).emit("pointerup", event)
		check(attempts.length === 1, "first road cancels the old pointer")
		skipped.present(structuredClone(game.board), false, structuredClone(second))
		check(
			skipped.pieces.targets.children.length === second.targets.length,
			"skipped projection converges to second targets",
		)
		const next = Array.getUnsafe(scene.pieces.targets.children, 0)

		next.emit("pointerdown", event)
		scene.pieces.cancel()
		next.emit("pointerup", event)
		check(attempts.length === 1, "adapter resize cancellation rejects retained pointer")
		next.emit("pointerdown", event)
		scene.present(game.board, false, { ...second, generation: second.generation + 1, targets: [] })
		next.emit("pointerup", event)
		check(attempts.length === 1, "reset cancels retained pointer")
		check(
			Array.some(
				second.targets,
				attempt =>
					!Array.some(
						first.targets,
						previous =>
							previous.kind === "free-road" &&
							attempt.kind === "free-road" &&
							previous.attempt.edge === attempt.attempt.edge,
					),
			),
			"second projection includes a newly legal extension",
		)

		return receipts
	} finally {
		scene.root.destroy({ children: true })
		skipped.root.destroy({ children: true })
	}
}
