import { String as Str } from "effect"

/** Service bindings the site worker receives from `infra/alchemy.run.ts`. */
interface Env {
	readonly ASSETS: { readonly fetch: (request: Request) => Promise<Response> }
	readonly BACKEND: { readonly fetch: (request: Request) => Promise<Response> }
}

/** Client routes the app shell renders: the room starter and invite links. */
const appRoute = /^\/(online\/?|r\/[a-z2-7]{26}\/?)$/

/**
 * Site entry. Room traffic goes to the Backend worker over its service
 * binding, cookies and socket upgrades included. Client routes get the app
 * shell at `/`. Everything else is a static asset.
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
