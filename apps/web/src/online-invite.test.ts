// oxlint-disable effecttsgo/unstable-api-usage -- @effect/platform-browser's Clipboard is marked unstable at 4.1.4.
import { Clipboard } from "@effect/platform-browser"
import { Array, Effect, Ref } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { code, origin } from "../test/online-fixture"
import { Message } from "./message"
import { CopyInvite } from "./online"

const link = `${origin}/r/${code}`

const clipboard = (writeString: (text: string) => Effect.Effect<void, Clipboard.ClipboardError>) =>
	Clipboard.make({
		read: Effect.die("unused"),
		readString: Effect.die("unused"),
		write: () => Effect.die("unused"),
		writeString,
	})

const copy = (fake: Clipboard.Clipboard) =>
	CopyInvite.make({ link }).effect.pipe(
		Effect.provide(CopyInvite.layer),
		Effect.provideService(Clipboard.Clipboard, fake),
	)

describe("online invite", () => {
	it("reports a copied invite link", () =>
		Effect.runPromise(
			Effect.gen(function* () {
				const written = yield* Ref.make(Array.empty<string>())
				const message = yield* copy(clipboard(text => Ref.update(written, all => [...all, text])))
				const texts = yield* Ref.get(written)

				expect(message).toEqual(Message.CopiedInvite({ copied: true }))
				expect(texts).toEqual([link])
			}),
		))

	it("reports a refused clipboard as not copied", () =>
		Effect.runPromise(
			Effect.gen(function* () {
				const message = yield* copy(
					clipboard(() =>
						Effect.fail(new Clipboard.ClipboardError({ message: "denied", cause: "test" })),
					),
				)

				expect(message).toEqual(Message.CopiedInvite({ copied: false }))
			}),
		))
})
