import type { PieceTextures } from "../src/canvas/piece-scene"
import { Array, Effect, Exit, Option, Record, Scope, String as Str } from "effect"
import { Application, Sprite, Texture } from "pixi.js"
import { colors } from "../src/canvas/art"
import { acquirePieceTextures, acquireTexture } from "../src/canvas/board-textures"
import { pieceSvg } from "../src/canvas/piece-art"
import { acquireInitialized } from "../src/canvas/pixi-board"

const assert = (condition: boolean, message: string) => {
	// A failed browser assertion must abort verification.
	if (condition === false) throw new Error(message)
}

const pixels = (texture: Texture, app: Application) => {
	const sprite = new Sprite(texture)
	const rendered = app.renderer.extract.canvas(sprite)
	sprite.destroy()

	// A non-canvas renderer result must fail browser texture verification.
	if (!(rendered instanceof HTMLCanvasElement)) throw new Error("Expected browser canvas")

	// A missing pixel context must fail browser texture verification.
	const context = Option.getOrThrow(Option.fromNullishOr(rendered.getContext("2d")))

	return { canvas: rendered, context }
}

const allTextures = (textures: PieceTextures) =>
	Array.flatMap(Record.values(textures), pieces => Record.values(pieces))

const run = Effect.gen(function* () {
	const retained = yield* Effect.scoped(
		Effect.gen(function* () {
			const textures = yield* acquirePieceTextures

			const owned = Array.map(allTextures(textures), texture => ({
				texture,
				source: texture.source,
			}))

			const app = yield* acquireInitialized({
				create: () => new Application(),
				initialize: application => application.init({ autoStart: false, preference: "webgl" }),
				destroy: application => application.destroy(true, { children: true }),
			})

			for (const kind of ["road", "settlement", "city"] as const) {
				for (const [seat, { name, value: color }] of [
					["red", colors[0]],
					["blue", colors[1]],
					["orange", colors[2]],
					["white", colors[3]],
				] as const) {
					const svg = pieceSvg({ kind, color })
					assert(!Str.includes("currentColor")(svg), `${name} ${kind} has an explicit fill`)
					const { canvas, context } = pixels(textures[seat][kind], app)
					assert(canvas.width === 184 && canvas.height === 152, "Texture dimensions")
					const data = context.getImageData(0, 0, canvas.width, canvas.height).data
					assert(
						data.some((value, i) => i % 4 === 3 && value > 0),
						"Texture draws pixels",
					)

					context.fillStyle = color
					context.fillRect(0, 0, 1, 1)
					const swatch = context.getImageData(0, 0, 1, 1).data
					context.clearRect(0, 0, 1, 1)
					assert(
						data.some(
							(value, i) =>
								i % 4 === 0 &&
								value === swatch[0] &&
								data[i + 1] === swatch[1] &&
								data[i + 2] === swatch[2] &&
								data[i + 3] === 255,
						),
						`${name} ${kind} draws the supplied body color`,
					)

					const paddedTexture = yield* acquireTexture(
						Str.replace(
							'width="184" height="152" viewBox="-40 -46 92 76"',
							'width="224" height="192" viewBox="-50 -56 112 96"',
						)(svg),
					)

					const padded = pixels(paddedTexture, app)

					const paddedData = padded.context.getImageData(0, 0, 224, 192).data

					for (let y = 0; y < 192; y++) {
						for (let x = 0; x < 224; x++) {
							const inside = x >= 20 && x < 204 && y >= 20 && y < 172

							for (let channel = 0; channel < 4; channel++) {
								const actual = paddedData[(y * 224 + x) * 4 + channel]
								const expected = inside ? data[((y - 20) * 184 + x - 20) * 4 + channel] : 0
								assert(actual === expected, `${name} ${kind} preserves the full outline`)
							}
						}
					}

					const label = document.createElement("figure")
					const caption = document.createElement("figcaption")
					caption.textContent = `${name} ${kind}`
					label.append(canvas, caption)
					document.body.append(label)
				}
			}

			return owned
		}),
	)

	for (const { texture, source } of retained) {
		assert(texture.destroyed && source.destroyed, "Scope closes texture and source after rendering")
	}

	for (const failure of ["decode", "initialize"]) {
		const scope = yield* Scope.make()
		const failedApp = new Application()
		const failedStage = failedApp.stage

		if (failure === "decode") failedStage.destroy()
		const textures = yield* acquirePieceTextures.pipe(Scope.provide(scope))
		const owned = Array.map(allTextures(textures), texture => ({ texture, source: texture.source }))

		const exit = yield* Effect.exit(
			(failure === "decode"
				? acquireTexture("<svg invalid").pipe(Effect.asVoid)
				: acquireInitialized({
						create: () => failedApp,
						initialize: application =>
							application.init({ autoStart: false, preference: "webgl" }).then(() => {
								// Deliberately reject initialization to verify texture cleanup.
								throw new Error("Fixture initialization failure")
							}),
						destroy: application => application.destroy(true, { children: true }),
					}).pipe(Effect.asVoid)
			).pipe(Scope.provide(scope)),
		)

		assert(Exit.isFailure(exit), `${failure} fails acquisition`)
		yield* Scope.close(scope, exit)

		if (failure === "initialize")
			assert(failedStage.destroyed, "Failed real Pixi init is destroyed")

		for (const { texture, source } of owned) {
			assert(texture.destroyed && source.destroyed, `${failure} releases every texture and source`)
		}
	}

	// The verification page requires its result element to report failures.
	Option.getOrThrow(Option.fromNullishOr(document.querySelector("#result"))).textContent = "passed"
})

Effect.runPromise(run).catch(error => {
	// The verification page requires its result element to report failures.
	Option.getOrThrow(Option.fromNullishOr(document.querySelector("#result"))).textContent =
		String(error)
})
