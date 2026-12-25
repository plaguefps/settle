import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Turso from "@alchemy.run/turso"
import * as Alchemy from "alchemy"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import Backend from "../apps/server/src/index.ts"

/** Turso asks for a token only when a deploy reaches its database, never under `vpr dev`. */
export const providers = Layer.merge(Cloudflare.providers(), Turso.providers())

/**
 * Local and future cloud composition for rooms. The Vite site owns
 * the public origin and forwards `/api/*` to the Backend worker, which hosts
 * the `GameRoom` Durable Object and has no public URL of its own.
 */
export default Alchemy.Stack(
	"Settle",
	{ providers, state: Alchemy.localState() },
	Effect.gen(function* () {
		const port = yield* Config.Port("SETTLE_DEV_PORT").pipe(Config.withDefault(5199))
		// Relative to the working directory; the server integration suite runs from apps/server.
		const rootDir = yield* Config.String("SETTLE_WEB_ROOT").pipe(Config.withDefault("apps/web"))

		const web = yield* Cloudflare.Website.Vite("Web", {
			rootDir,
			main: "src/worker.ts",
			env: { BACKEND: Backend },
			// Website.Foldkit added this fallback for a client-only build; Website.Vite does not.
			assets: { runWorkerFirst: ["/api/*"], notFoundHandling: "single-page-application" },
			// Takes the next free port when another checkout's stack holds this one.
			dev: { host: "127.0.0.1", port },
		})

		return { url: web.url }
	}),
)
