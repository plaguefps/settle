import { Cause, Effect, Fiber, ManagedRuntime, Option, Queue } from "effect"
import { BoardRenderer, type BoardProjection } from "./board-renderer"
import { layer } from "./pixi-board"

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
			container.className = "board-canvas"
			this.appendChild(container)

			const runtime = ManagedRuntime.make(layer(container))
			const updates = Effect.runSync(Queue.sliding<boolean>(1))

			const consume = Effect.gen({ self: this }, function* () {
				const renderer = yield* BoardRenderer

				while (true) {
					yield* Queue.take(updates)

					const latest = this.latest

					if (Option.isSome(latest)) yield* renderer.present(latest.value)
				}
			})

			const work = Effect.runFork(
				Effect.gen(function* () {
					const context = yield* runtime.contextEffect

					return yield* consume.pipe(Effect.provide(context))
				}).pipe(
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
					Effect.ensuring(runtime.disposeEffect),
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
