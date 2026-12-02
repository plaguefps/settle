import { cn } from "cn"
import { Array, Cause, Effect, Fiber, Option, Queue } from "effect"
import { type BoardProjection } from "./board-renderer"
import { makeBoardRenderer } from "./pixi-board"

interface Connection {
	readonly container: HTMLElement
	readonly updates: Queue.Queue<boolean>
	readonly shutdown: Effect.Effect<void>
}

export const registerBoardElement = () => {
	if (Option.isSome(Option.fromNullishOr(customElements.get("settle-board")))) return

	class SettleBoard extends HTMLElement {
		private latest: Option.Option<BoardProjection> = Option.none()
		private connection: Option.Option<Connection> = Option.none()

		set projection(value: BoardProjection) {
			this.latest = Option.some(value)

			if (Option.isSome(this.connection)) Queue.offerUnsafe(this.connection.value.updates, true)
		}

		connectedCallback() {
			if (Option.isSome(this.connection)) return

			const container = document.createElement("div")
			container.className = cn("block size-full *:block *:size-full")
			this.appendChild(container)

			const updates = Effect.runSync(Queue.sliding<boolean>(1))

			const consume = Effect.gen({ self: this }, function* () {
				const renderer = yield* makeBoardRenderer({
					host: container,
					attempted: detail =>
						queueMicrotask(() => {
							if (Option.isSome(this.connection) && this.connection.value.container === container)
								this.dispatchEvent(new CustomEvent("placement-attempted", { detail }))
						}),
					finished: detail =>
						queueMicrotask(() => {
							if (
								Option.isSome(this.connection) &&
								this.connection.value.container === container &&
								Option.isSome(this.latest) &&
								this.latest.value.animations.generation === detail.generation &&
								Array.some(
									this.latest.value.animations.requests,
									request => request.id === detail.id,
								)
							)
								this.dispatchEvent(new CustomEvent("animation-finished", { detail }))
						}),

					isConnected: () =>
						Option.isSome(this.connection) && this.connection.value.container === container,
				})

				const updatesLoop = Effect.gen({ self: this }, function* () {
					while (true) {
						yield* Queue.take(updates)

						const latest = this.latest

						if (Option.isSome(latest)) yield* renderer.present(latest.value)
					}
				})

				return yield* Effect.raceFirst(updatesLoop, renderer.failure)
			})

			const work = Effect.runFork(
				Effect.scoped(consume).pipe(
					Effect.catchCause(cause => {
						if (
							Cause.hasInterruptsOnly(cause) ||
							Option.isNone(this.connection) ||
							this.connection.value.container !== container
						)
							return Effect.void

						return Effect.logError(cause).pipe(
							Effect.andThen(
								Effect.sync(() => {
									this.dispatchEvent(
										new CustomEvent("render-failed", {
											detail: {
												message: "The board could not be rendered. Try reloading the page.",
											},
										}),
									)
								}),
							),
						)
					}),
				),
			)

			this.connection = Option.some({
				container,
				updates,
				shutdown: Fiber.interrupt(work),
			})
			Queue.offerUnsafe(updates, true)
		}

		disconnectedCallback() {
			if (Option.isNone(this.connection)) return

			const connection = this.connection.value
			this.connection = Option.none()
			connection.container.remove()
			Effect.runFork(connection.shutdown)
		}
	}

	customElements.define("settle-board", SettleBoard)
}
