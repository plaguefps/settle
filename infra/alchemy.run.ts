import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Turso from "@alchemy.run/turso"
import * as Alchemy from "alchemy"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import Backend from "../apps/server/src/index.ts"
import { productionStage } from "../apps/server/src/stage.ts"

/** Turso asks for a token only when a deploy reaches its database, never under `vpr dev`. */
export const providers = Layer.merge(Cloudflare.providers(), Turso.providers())

/**
 * What was deployed is kept on Cloudflare, so that a later run on any machine can update or
 * destroy it. The local stack keeps its own on disk, and needs no Cloudflare account.
 */
const state = Layer.unwrap(
	Alchemy.AlchemyContext.pipe(
		Effect.map(({ dev }) => (dev ? Alchemy.localState() : Cloudflare.state())),
	),
)

/** The site's name, which its address starts with. No stage but production's gets production's. */
const siteName = Effect.map(Alchemy.Stage, stage =>
	stage === productionStage ? "settle" : `settle-${stage}`,
)

/**
 * Local and cloud composition for rooms. The Effect UI site owns
 * the public origin and forwards `/api/*` to the Backend worker, which hosts
 * the `GameRoom` Durable Object and has no public URL of its own.
 */
export default Alchemy.Stack(
	"Settle",
	{ providers, state },
	Effect.gen(function* () {
		const port = yield* Config.Port("SETTLE_DEV_PORT").pipe(Config.withDefault(5199))
		// Relative to the working directory; the server integration suite runs from apps/server.
		const rootDir = yield* Config.String("SETTLE_WEB_ROOT").pipe(Config.withDefault("apps/web"))

		// Declared here once. The site's build would run the class itself again, and fail on its routes.
		const backend = yield* Backend

		const web = yield* Cloudflare.Website.EffectUI("Web", {
			name: yield* siteName,
			rootDir,
			main: "src/worker.ts",
			env: { BACKEND: backend },
			assets: { runWorkerFirst: ["/api/*"] },
			// What a deploy compares to tell whether to rebuild, besides the packages the site imports.
			// `public` is outside `rootDir`, so a change to it alone would go unnoticed.
			memo: { include: ["**/*", "../../public/**"], lockfile: true },
			// Takes the next free port when another checkout's stack holds this one.
			dev: { host: "127.0.0.1", port },
		})

		return { url: web.url }
	}),
)
