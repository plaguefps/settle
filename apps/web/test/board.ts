import { standardDeck } from "@settle/game-engine"
import { attemptTurn } from "@settle/game-engine"
import { attemptPlacement, createSetup, projectSetup } from "@settle/game-engine"
import { Game } from "@settle/game-engine"
import { createBaseBoard } from "@settle/game-model"
import { Array, Deferred, Duration, Effect, Fiber, Option, Schema } from "effect"
import { Application } from "pixi.js"
import { actingView } from "../../../packages/game-engine/src/view-fixture"
import { gamePieces } from "../src/app/screen"
import { setupPieces } from "../src/app/screen"
import { registerBoardElement } from "../src/canvas/board-element.ts"
import { BoardAttempt } from "../src/canvas/board-renderer"
import { AnimationId, BoardAnimationFinished } from "../src/canvas/board-renderer.ts"
import { acquireInitialized, makeBoardRenderer } from "../src/canvas/pixi-board.ts"
import { purchaseGame } from "./game-fixture"

const assert = (condition: boolean, message: string) => {
	// A failed browser assertion must abort verification.
	if (condition === false) throw new Error(message)
}

const delay = (ms: number) => Effect.sleep(Duration.millis(ms))

const until = (predicate: () => boolean) =>
	Effect.gen(function* () {
		for (let i = 0; i < 200; i++) {
			if (predicate()) return
			yield* delay(25)
		}

		// A lifecycle timeout must fail browser verification.
		throw new Error("Timed out waiting for board lifecycle")
	})

const initGate = Deferred.makeUnsafe<boolean>()

const initStarted = Deferred.makeUnsafe<boolean>()

const delayedInit = (application: Application) =>
	application.init({ autoStart: false, preference: "webgl" }).then(() => {
		Deferred.doneUnsafe(initStarted, Effect.succeed(true))

		return Effect.runPromise(Deferred.await(initGate).pipe(Effect.asVoid))
	})

const run = Effect.gen(function* () {
	const late = new Application()
	let destroyed = 0

	const pending = yield* Effect.forkChild(
		Effect.scoped(
			acquireInitialized({
				create: () => late,
				initialize: delayedInit,
				destroy: application => {
					application.destroy(true, { children: true })
					destroyed++
				},
			}),
		),
	)

	yield* Deferred.await(initStarted)
	const interrupted = yield* Effect.forkChild(Fiber.interrupt(pending))
	assert(destroyed === 0, "pending init retains ownership")
	yield* Deferred.succeed(initGate, true)
	yield* Fiber.join(interrupted)
	assert(destroyed === 1, "late real Pixi initialization is destroyed")

	const board = yield* createBaseBoard({ seed: 2025 })

	const hexes = [Array.getUnsafe(board.hexes, 0).id]

	const request = (id: string) => ({
		id: AnimationId.make(id),
		kind: "HighlightTiles" as const,
		hexes,
	})

	registerBoardElement()

	const element = document.createElement("settle-board")
	element.style.cssText = "display:block;width:720px;height:660px"
	const events: BoardAnimationFinished[] = []
	const failures: Event[] = []

	element.addEventListener("animation-finished", event => {
		if (event instanceof CustomEvent && Schema.is(BoardAnimationFinished)(event.detail))
			events.push(event.detail)
	})
	element.addEventListener("render-failed", event => failures.push(event))
	Object.assign(element, {
		projection: {
			board,
			pieces: setupPieces({
				setup: projectSetup(createSetup({ board, seatCount: 3, generation: 0 })),
				robber: board.robber,
			}),
			isTopologyVisible: false,
			animations: { generation: 0, requests: [request("first")] },
		},
	})
	document.body.append(element)
	element.remove()
	yield* delay(100)
	assert(
		element.querySelectorAll("canvas").length === 0 && events.length === 0,
		"disconnect during pending initialization never attaches a late canvas or acknowledges",
	)
	document.body.append(element)
	Object.assign(element, {
		projection: {
			board: structuredClone(board),
			pieces: setupPieces({
				setup: projectSetup(createSetup({ board, seatCount: 3, generation: 0 })),
				robber: board.robber,
			}),
			isTopologyVisible: true,
			animations: { generation: 0, requests: [request("first"), request("second")] },
		},
	})
	yield* until(() => Option.isSome(Option.fromNullishOr(element.querySelector("canvas"))))
	yield* delay(450)

	// A missing board canvas must fail browser verification.
	const firstCanvas = Option.getOrThrow(Option.fromNullishOr(element.querySelector("canvas")))
	const gl = firstCanvas.getContext("webgl2") || firstCanvas.getContext("webgl")

	assert(Option.isSome(Option.fromNullishOr(gl)), "real WebGL context")
	yield* until(() => events.length === 2)
	assert(
		Array.every(events, event => event.generation === 0),
		"generation qualified completion",
	)
	Object.assign(element, {
		projection: {
			board,
			pieces: setupPieces({
				setup: projectSetup(createSetup({ board, seatCount: 3, generation: 1 })),
				robber: board.robber,
			}),
			isTopologyVisible: false,
			animations: { generation: 1, requests: [request("replay")] },
		},
	})
	yield* delay(100)
	element.remove()
	yield* delay(1000)
	assert(events.length === 2, "disconnect suppresses stale completion")
	document.body.append(element)
	yield* until(
		() =>
			Option.isSome(Option.fromNullishOr(element.querySelector("canvas"))) && events.length === 3,
	)
	assert(firstCanvas !== element.querySelector("canvas"), "reconnect owns new canvas")
	assert(Array.getUnsafe(events, 2).id === "replay", "retained unacknowledged request replays")
	Object.assign(element, {
		projection: {
			board,
			pieces: setupPieces({
				setup: projectSetup(createSetup({ board, seatCount: 3, generation: 2 })),
				robber: board.robber,
			}),
			isTopologyVisible: false,
			animations: { generation: 2, requests: [request("stale")] },
		},
	})
	Object.assign(element, {
		projection: {
			board,
			pieces: setupPieces({
				setup: projectSetup(createSetup({ board, seatCount: 3, generation: 3 })),
				robber: board.robber,
			}),
			isTopologyVisible: false,
			animations: { generation: 3, requests: [request("current")] },
		},
	})
	yield* until(() => events.length === 4)
	assert(Array.getUnsafe(events, 3).generation === 3, "coalesced generations suppress old requests")
	element.style.width = "390px"
	yield* delay(100)
	assert(
		// A missing board canvas must fail browser verification.
		Option.getOrThrow(Option.fromNullishOr(element.querySelector("canvas"))).clientWidth === 390,
		"resize observer updates renderer",
	)
	element.remove()
	assert(failures.length === 0, "native lifecycle has no render failures")

	document.body.append(element)
	Object.assign(element, {
		projection: {
			board: { ...board, vertices: [] },
			pieces: setupPieces({
				setup: projectSetup(createSetup({ board, seatCount: 3, generation: 4 })),
				robber: board.robber,
			}),
			isTopologyVisible: false,
			animations: { generation: 4, requests: [] },
		},
	})
	yield* until(() => failures.length === 1)
	assert(
		element.querySelectorAll("canvas").length === 0,
		"terminal present error closes renderer scope",
	)
	element.remove()

	const host = document.createElement("div")
	host.style.cssText = "width:720px;height:660px"
	document.body.append(host)
	yield* Effect.scoped(
		Effect.gen(function* () {
			const renderer = yield* makeBoardRenderer({
				host,
				isConnected: () => true,
				finished: () => {},
				attempted: () => {},
			})

			yield* renderer.present({
				board,
				pieces: setupPieces({
					setup: projectSetup(createSetup({ board, seatCount: 3, generation: 0 })),
					robber: board.robber,
				}),
				isTopologyVisible: false,
				animations: { generation: 0, requests: [] },
			})
			// A missing board canvas must fail browser verification.
			const canvas = Option.getOrThrow(Option.fromNullishOr(host.querySelector("canvas")))
			const snapshot = () => canvas.toDataURL()
			const base = snapshot()

			yield* renderer.present({
				board,
				pieces: setupPieces({
					setup: projectSetup(createSetup({ board, seatCount: 3, generation: 0 })),
					robber: board.robber,
				}),
				isTopologyVisible: false,
				animations: { generation: 0, requests: [request("pixels")] },
			})
			yield* Effect.sleep("450 millis")
			yield* renderer.present({
				board,
				pieces: setupPieces({
					setup: projectSetup(createSetup({ board, seatCount: 3, generation: 0 })),
					robber: board.robber,
				}),
				isTopologyVisible: false,
				animations: { generation: 0, requests: [request("pixels")] },
			})
			assert(snapshot() !== base, "highlight changes real rasterized pixels")
			yield* renderer.present({
				board,
				pieces: setupPieces({
					setup: projectSetup(createSetup({ board, seatCount: 3, generation: 0 })),
					robber: Array.getUnsafe(hexes, 0),
				}),
				isTopologyVisible: true,
				animations: { generation: 0, requests: [request("pixels")] },
			})
			yield* Effect.sleep("600 millis")
			yield* renderer.present({
				board,
				pieces: setupPieces({
					setup: projectSetup(createSetup({ board, seatCount: 3, generation: 0 })),
					robber: Array.getUnsafe(hexes, 0),
				}),
				isTopologyVisible: true,
				animations: { generation: 0, requests: [request("pixels")] },
			})
			assert(snapshot() !== base, "board updates during motion render")
		}),
	)
	assert(host.querySelectorAll("canvas").length === 0, "scope removes canvas")
	host.remove()
	// The verification page requires its result element to report failures.
	Option.getOrThrow(Option.fromNullishOr(document.querySelector("#result"))).textContent = "passed"
})

const inputFixture = Effect.gen(function* () {
	const board = yield* createBaseBoard({ seed: 2025 })
	let setup = createSetup({ board, seatCount: 3, generation: 20 })
	let delivered = 0
	const element = document.createElement("settle-board")
	const status = document.createElement("pre")
	status.id = "input-state"
	element.id = "input-board"
	element.style.cssText = "display:block;width:720px;height:660px"

	const point = (id: string) => {
		// Missing referenced board geometry must fail the test.
		const vertex = Option.getOrThrow(Array.findFirst(board.vertices, vertex => vertex.id === id))

		return { x: (Math.sqrt(3) / 2) * 58 * vertex.point.x, y: 29 * vertex.point.y }
	}

	const present = () => {
		const view = projectSetup(setup)
		Object.assign(element, {
			projection: {
				board: structuredClone(board),
				pieces: setupPieces({ setup: view, robber: board.robber }),
				isTopologyVisible: false,
				animations: { generation: setup.generation, requests: [] },
			},
		})
		const progress = view.progress

		const targets =
			progress.kind === "complete"
				? []
				: progress.kind === "settlement"
					? Array.map(progress.legalVertices, id => ({ id, ...point(id) }))
					: Array.map(progress.legalEdges, id => {
							// Missing referenced board geometry must fail the test.
							const edge = Option.getOrThrow(Array.findFirst(board.edges, edge => edge.id === id))
							const a = point(edge.vertices[0])
							const b = point(edge.vertices[1])

							return { id, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
						})

		status.textContent = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown))({
			step: setup.placements.length,
			generation: setup.generation,
			seatCount: setup.seatCount,
			delivered,
			targets,
			settlements: view.settlements.length,
			roads: view.roads.length,
		})
	}

	element.addEventListener("placement-attempted", event => {
		if (
			!(event instanceof CustomEvent) ||
			!Schema.is(BoardAttempt)(event.detail) ||
			event.detail.kind !== "setup"
		)
			// Abort the test when the fixture does not reach the required state.
			throw new Error("Invalid native attempt")
		delivered++
		const result = attemptPlacement({ setup, attempt: event.detail.attempt })

		// A rejected fixture action must abort the test.
		if (result.kind !== "accepted") throw new Error(`Native rejection ${result.reason.kind}`)
		setup = result.setup
		present()
	})

	const control = (name: string, action: () => void) => {
		const button = document.createElement("button")
		button.textContent = name
		button.onclick = action
		document.body.append(button)
	}

	control("Reset 3", () => {
		setup = createSetup({ board, seatCount: 3, generation: setup.generation + 1 })
		present()
	})
	control("Reset 4", () => {
		setup = createSetup({ board, seatCount: 4, generation: setup.generation + 1 })
		present()
	})
	control("Clone projection", present)
	control("Coalesced reset", () => {
		for (let i = 0; i < 5; i++) {
			setup = createSetup({ board, seatCount: setup.seatCount, generation: setup.generation + 1 })
			present()
		}
	})
	control("Resize board", () => {
		element.style.width = "390px"
		element.style.height = "500px"
	})
	control("Disconnect board", () => element.remove())
	control("Reconnect board", () => document.body.append(element))
	document.body.append(status, element)
	present()
})

Effect.runPromise(
	run.pipe(
		Effect.andThen(inputFixture),
		Effect.andThen(() => Effect.sync(normalFixture)),
	),
).catch(error => {
	// The verification page requires its result element to report failures.
	Option.getOrThrow(Option.fromNullishOr(document.querySelector("#result"))).textContent =
		String(error)
	// Rethrow so browser verification records the original test failure.
	throw error
})

const normalFixture = () => {
	let game = purchaseGame()
	let kind: "road" | "settlement" | "city" = "city"
	const element = document.createElement("settle-board")
	element.id = "normal-board"
	element.style.cssText = "display:block;width:720px;height:660px"
	const status = document.createElement("pre")
	status.id = "normal-state"

	const present = () => {
		const view = actingView(game)
		const pieces = gamePieces({ game: view, kind })
		Object.assign(element, {
			projection: {
				board: game.board,
				pieces,
				isTopologyVisible: false,
				animations: { generation: game.generation, requests: [] },
			},
		})
		status.dataset.cities = String(
			Array.filter(game.buildings, piece => piece.kind === "city").length,
		)

		status.textContent = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown))({
			fixture: true,
			game,
			view,
			targets: pieces.targets,
		})
	}

	element.addEventListener("placement-attempted", event => {
		if (
			!(event instanceof CustomEvent) ||
			!Schema.is(BoardAttempt)(event.detail) ||
			(event.detail.kind !== "build" && event.detail.kind !== "robber")
		)
			// Abort the test when the fixture does not reach the required state.
			throw new Error("Expected fixture build or robber envelope")
		const result = attemptTurn({ game, attempt: event.detail.attempt })

		// A rejected fixture action must abort the test.
		if (result.kind !== "accepted") throw new Error(result.reason.kind)
		game = result.game
		present()
	})
	const heading = document.createElement("h2")
	heading.textContent = "Validated normal-purchase fixture. Not public play."
	document.body.append(heading, status, element)

	for (const value of ["road", "settlement", "city"] as const) {
		const button = document.createElement("button")
		button.textContent = `Fixture ${value}`
		button.onclick = () => {
			kind = value
			present()
		}

		document.body.append(button)
	}

	const fixtureControl = (name: string, action: () => void) => {
		const button = document.createElement("button")
		button.textContent = name
		button.onclick = () => {
			action()
			present()
		}

		document.body.append(button)
	}

	fixtureControl("Fixture move robber", () => {
		game = Game.make({
			...game,
			progress: {
				kind: "running",
				remaining: standardDeck(),
				turn: { seat: "A", timing: { kind: "after-roll", dice: [3, 4] }, actionCardUsed: false },
				activity: { kind: "moving-robber", cause: "seven" },
			},
		})
	})
	fixtureControl("Fixture live robber", () => {
		game = Game.make({
			...game,
			robber: Array.getUnsafe(
				Array.filter(game.board.hexes, hex => hex.id !== game.board.robber),
				0,
			).id,
		})
	})
	fixtureControl("Fixture reset robber", () => {
		game = Game.make({ ...game, robber: game.board.robber })
	})
	fixtureControl("Fixture resize", () => {
		element.style.width = "390px"
		element.style.height = "500px"
	})

	present()
}
