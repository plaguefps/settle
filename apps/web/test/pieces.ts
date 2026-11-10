import { Effect, Option, String as Str } from "effect"
import { colors } from "../src/art"
import { pieceSvg } from "../src/piece-art"

const assert = (condition: boolean, message: string) => {
	if (condition === false) throw new Error(message)
}

const pixels = (svg: string) =>
	Effect.gen(function* () {
		const image = new Image()
		image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`
		yield* Effect.promise(() => image.decode())
		const canvas = document.createElement("canvas")
		canvas.width = image.naturalWidth
		canvas.height = image.naturalHeight
		const context = Option.getOrThrow(Option.fromNullishOr(canvas.getContext("2d")))
		context.drawImage(image, 0, 0)

		return { canvas, context }
	})

const run = Effect.gen(function* () {
	for (const kind of ["road", "settlement", "city"] as const) {
		for (const { name, value: color } of colors) {
			const svg = pieceSvg({ kind, color })
			assert(!Str.includes("currentColor")(svg), `${name} ${kind} has an explicit fill`)
			const { canvas, context } = yield* pixels(svg)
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

			const padded = yield* pixels(
				Str.replace(
					'width="184" height="152" viewBox="-40 -46 92 76"',
					'width="224" height="192" viewBox="-50 -56 112 96"',
				)(svg),
			)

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

	Option.getOrThrow(Option.fromNullishOr(document.querySelector("#result"))).textContent = "passed"
})

Effect.runPromise(run).catch(error => {
	Option.getOrThrow(Option.fromNullishOr(document.querySelector("#result"))).textContent =
		String(error)
})
