import { String as Str } from "effect"

/** Service bindings the site worker receives from `infra/alchemy.run.ts`. */
interface Env {
	readonly ASSETS: { readonly fetch: (request: Request) => Promise<Response> }
	readonly BACKEND: { readonly fetch: (request: Request) => Promise<Response> }
}

/** The client routes the app shell renders besides `/`: an invite link and the achievements. */
const appRoute = /^\/(?:r\/[a-z2-7]{26}|achievements)\/?$/

/**
 * Site entry. Room traffic goes to the Backend worker over its service
 * binding, cookies and socket upgrades included. An invite link and
 * `/achievements` get the app shell at `/`. Everything else is a static asset.
 */
export default {
	fetch: (request: Request, env: Env): Promise<Response> => {
		const url = new URL(request.url)

		if (Str.startsWith("/api/")(url.pathname)) return env.BACKEND.fetch(request)

		return appRoute.test(url.pathname)
			? env.ASSETS.fetch(new Request(new URL("/", url), request))
			: env.ASSETS.fetch(request)
	},
}
