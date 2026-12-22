import { NodeFileSystem, NodePath } from "@effect/platform-node"
import { Array, Effect, FileSystem, Layer, Path, String as Str } from "effect"
import { describe, expect, it } from "vite-plus/test"

const srcDir = `${import.meta.dirname}/../src`

const nodeLayer = Layer.merge(NodeFileSystem.layer, NodePath.layer)

const runNode = <A, E>(effect: Effect.Effect<A, E, FileSystem.FileSystem | Path.Path>) =>
	effect.pipe(Effect.provide(nodeLayer), Effect.runPromise)

describe("web architecture invariants", () => {
	it("names component modules for what they render, without a -view suffix", () =>
		runNode(
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem
				const path = yield* Path.Path

				const files = yield* fs.readDirectory(path.resolve(srcDir, "components"), {
					recursive: true,
				})

				const viewFiles = Array.filter(files, name => /-view\./.test(name))

				expect(viewFiles).toEqual([])
			}),
		))

	it("gives every --text-* token in style.css a name not shared with --color-*", () =>
		runNode(
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem
				const path = yield* Path.Path
				const css = yield* fs.readFileString(path.resolve(srcDir, "style.css"))

				const colors = new Set(
					Array.map(Array.fromIterable(Str.matchAll(/--color-([a-z0-9-]+)\s*:/g)(css)), m => m[1]),
				)

				const textTokens = Array.map(
					Array.fromIterable(Str.matchAll(/--text-([a-z0-9-]+)\s*:/g)(css)),
					m => m[1],
				)

				const collisions = Array.filter(textTokens, name => colors.has(name))

				expect(collisions).toEqual([])
			}),
		))
})
