import { registerHooks } from "node:module"
/* oxlint-disable effecttsgo/node-builtin-import -- a loader hook, which runs before any module loads. */
import { String as Str } from "effect"

/** Lets Node load this workspace's TypeScript source, whose imports name no extension. */
registerHooks({
	resolve(specifier, context, next) {
		try {
			return next(specifier, context)
		} catch (error) {
			if (!Str.startsWith(".")(specifier)) throw error

			return next(`${specifier}.ts`, context)
		}
	},
})
