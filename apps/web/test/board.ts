import { createBaseBoard } from "@settle/game-model"
import { Array, Deferred, Duration, Effect, Fiber, Option, Schema } from "effect"
import { Application } from "pixi.js"
import { registerBoardElement } from "../src/board-element.ts"
import { AnimationId, BoardAnimationFinished } from "../src/board-renderer.ts"
import { acquireInitialized, makeBoardRenderer } from "../src/pixi-board.ts"

const assert = (condition: boolean, message: string) => {
	if (condition === false) throw new Error(message)
}

const delay = (ms: number) => Effect.sleep(Duration.millis(ms))

const until = (predicate: () => boolean) =>
	Effect.gen(function* () {
		for (let i = 0; i < 200; i++) {
			if (predicate()) return
			yield* delay(25)
		}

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
			isTopologyVisible: true,
			animations: { generation: 0, requests: [request("first"), request("second")] },
		},
	})
	yield* until(() => Option.isSome(Option.fromNullishOr(element.querySelector("canvas"))))
	yield* delay(450)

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
			isTopologyVisible: false,
			animations: { generation: 2, requests: [request("stale")] },
		},
	})
	Object.assign(element, {
		projection: {
			board,
			isTopologyVisible: false,
			animations: { generation: 3, requests: [request("current")] },
		},
	})
	yield* until(() => events.length === 4)
	assert(Array.getUnsafe(events, 3).generation === 3, "coalesced generations suppress old requests")
	element.style.width = "390px"
	yield* delay(100)
	assert(
		Option.getOrThrow(Option.fromNullishOr(element.querySelector("canvas"))).clientWidth === 390,
		"resize observer updates renderer",
	)
	element.remove()
	assert(failures.length === 0, "native lifecycle has no render failures")

	document.body.append(element)
	Object.assign(element, {
		projection: {
			board: { ...board, vertices: [] },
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
			})

			yield* renderer.present({
				board,
				isTopologyVisible: false,
				animations: { generation: 0, requests: [] },
			})
			const canvas = Option.getOrThrow(Option.fromNullishOr(host.querySelector("canvas")))
			const snapshot = () => canvas.toDataURL()
			const base = snapshot()

			yield* renderer.present({
				board,
				isTopologyVisible: false,
				animations: { generation: 0, requests: [request("pixels")] },
			})
			yield* Effect.sleep("450 millis")
			yield* renderer.present({
				board,
				isTopologyVisible: false,
				animations: { generation: 0, requests: [request("pixels")] },
			})
			assert(snapshot() !== base, "highlight changes real rasterized pixels")
			yield* renderer.present({
				board: { ...board, robber: Array.getUnsafe(hexes, 0) },
				isTopologyVisible: true,
				animations: { generation: 0, requests: [request("pixels")] },
			})
			yield* Effect.sleep("600 millis")
			yield* renderer.present({
				board: { ...board, robber: Array.getUnsafe(hexes, 0) },
				isTopologyVisible: true,
				animations: { generation: 0, requests: [request("pixels")] },
			})
			assert(snapshot() !== base, "board updates during motion render")
		}),
	)
	assert(host.querySelectorAll("canvas").length === 0, "scope removes canvas")
	host.remove()
	Option.getOrThrow(Option.fromNullishOr(document.querySelector("#result"))).textContent = "passed"
})

Effect.runPromise(run).catch(error => {
	Option.getOrThrow(Option.fromNullishOr(document.querySelector("#result"))).textContent =
		error.stack
	throw error
})
