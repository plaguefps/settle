import { String as Str } from "effect"

/** Service bindings the site worker receives from `infra/alchemy.run.ts`. */
interface Env {
	readonly ASSETS: { readonly fetch: (request: Request) => Promise<Response> }
	readonly BACKEND: { readonly fetch: (request: Request) => Promise<Response> }
}

/**
 * Site entry. Room traffic goes to the Backend worker over its service
 * binding, cookies and socket upgrades included. Everything else is a
 * static asset.
 */
export default {
	fetch: (request: Request, env: Env): Promise<Response> =>
		Str.startsWith("/api/")(new URL(request.url).pathname)
			? env.BACKEND.fetch(request)
			: env.ASSETS.fetch(request),
}
