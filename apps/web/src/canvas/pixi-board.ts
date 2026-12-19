import type { BoardAttempt } from "./board-renderer"
import { Deferred, Effect, Option } from "effect"
import { Application } from "pixi.js"
import { robberSvg } from "./art"
import { makeBoardAnimations } from "./board-animation"
import {
	BoardRenderError,
	type BoardProjection,
	type BoardAnimationFinished,
} from "./board-renderer"
import { makeBoardScene } from "./board-scene"
import { acquireTexture as texture, acquirePieceTextures } from "./board-textures"
import { terrainSvg } from "./terrain"

const failed = (cause: unknown) =>
	BoardRenderError.make({
		message: "The board could not be rendered. Try reloading the page.",
		cause,
	})

interface Initialization<A> {
	readonly create: () => A
	readonly initialize: (value: A) => Promise<void>
	readonly destroy: (value: A) => void
}

export const acquireInitialized = <A>({ create, initialize, destroy }: Initialization<A>) =>
	Effect.acquireRelease(
		Effect.uninterruptible(
			Effect.gen(function* () {
				const value = yield* Effect.sync(create)
				yield* Effect.tryPromise({ try: () => initialize(value), catch: failed }).pipe(
					Effect.tapError(() => Effect.sync(() => destroy(value))),
				)

				return value
			}),
		),
		value => Effect.sync(() => destroy(value)),
	)

interface RendererHost {
	readonly attempted: (attempt: BoardAttempt) => void
	readonly host: HTMLElement
	readonly isConnected: () => boolean
	readonly finished: (event: BoardAnimationFinished) => void
}

export const makeBoardRenderer = ({ host, isConnected, finished, attempted }: RendererHost) =>
	Effect.gen(function* () {
		const failure = yield* Deferred.make<never, BoardRenderError>()

		const report = (cause: unknown) => {
			Deferred.doneUnsafe(failure, Effect.fail(failed(cause)))
		}

		const tileTextures = yield* Effect.all(
			{
				forest: texture(terrainSvg("forest")),
				pasture: texture(terrainSvg("pasture")),
				fields: texture(terrainSvg("fields")),
				hills: texture(terrainSvg("hills")),
				mountains: texture(terrainSvg("mountains")),
				desert: texture(terrainSvg("desert")),
			},
			{ concurrency: 1 },
		)

		const pieceTextures = yield* acquirePieceTextures

		const robberTexture = yield* texture(robberSvg())

		const app = yield* acquireInitialized({
			create: () => new Application(),
			initialize: application =>
				application.init({
					autoStart: false,
					sharedTicker: false,
					backgroundAlpha: 0,
					antialias: true,
					resolution: Math.min(window.devicePixelRatio, 2),
					autoDensity: true,
					preference: "webgl",
				}),
			destroy: application => {
				if (Option.isSome(Option.fromNullishOr(application.renderer)))
					application.destroy(true, { children: true })
				else application.stage.destroy({ children: true })
			},
		})

		const scene = yield* Effect.acquireRelease(
			Effect.sync(() => makeBoardScene({ tileTextures, robberTexture, pieceTextures, attempted })),
			value => Effect.sync(() => value.root.destroy({ children: true })),
		)

		app.stage.addChild(scene.root)
		app.canvas.setAttribute("aria-hidden", "true")

		if (isConnected()) host.appendChild(app.canvas)

		const motion = window.matchMedia("(prefers-reduced-motion: reduce)")

		const animations = yield* Effect.acquireRelease(
			Effect.sync(() =>
				makeBoardAnimations({
					scene,
					frames: {
						now: () => performance.now(),
						request: callback => requestAnimationFrame(callback),
						cancel: id => cancelAnimationFrame(id),
						reduced: () => motion.matches,
					},
					render: () => app.render(),
					finished,
					failed: report,
				}),
			),
			value => Effect.sync(() => value.destroy()),
		)

		yield* Effect.acquireRelease(
			Effect.sync(() => {
				motion.addEventListener("change", animations.motionChanged)
			}),
			() => Effect.sync(() => motion.removeEventListener("change", animations.motionChanged)),
		)

		const resize = () => {
			const { width, height } = host.getBoundingClientRect()

			if (width <= 0 || height <= 0) return
			scene.pieces.cancel()
			app.renderer.resize(width, height)
			scene.root.scale.set(Math.min(width / 720, height / 660))
			scene.root.position.set(width / 2, height / 2)
			app.render()
		}

		const observer = yield* Effect.acquireRelease(
			Effect.sync(
				() =>
					new ResizeObserver(() => {
						try {
							resize()
						} catch (cause) {
							report(cause)
						}
					}),
			),
			value => Effect.sync(() => value.disconnect()),
		)

		observer.observe(host)
		resize()

		const present = Effect.fn("BoardRenderer.present")((projection: BoardProjection) =>
			Effect.try({
				try: () => {
					scene.present(projection.board, projection.isTopologyVisible, projection.pieces)
					animations.present(projection.animations)
					app.render()
				},
				catch: failed,
			}),
		)

		return { present, failure: Deferred.await(failure) }
	})
