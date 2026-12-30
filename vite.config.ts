import { effectNative, recommended, style } from "@effect/tsgo/oxlint-presets"
import { defineConfig } from "vite-plus"

const webCnRestriction = {
	name: "cn",
	message:
		"Import `cn` from `src/lib/cn.ts` instead of stock `cn`, which drops `--text-*` size tokens beside colors.",
}

const webEngineRestriction = {
	name: "@settle/game-engine",
	importNames: [
		"Game",
		"Setup",
		"attemptPlacement",
		"attemptTurn",
		"createSetup",
		"projectDraw",
		"projectFor",
		"projectPlacement",
		"projectSetup",
		"resolveDevelopmentDeck",
		"resolveRoll",
		"resolveTheft",
		"startGame",
	],
	message:
		"The browser never runs engine rules or holds `Game`/`Setup`; render from protocol views instead.",
}

export default defineConfig({
	lint: {
		options: { typeAware: true, typeCheck: true },
		extends: [recommended, effectNative, style],
		plugins: ["typescript", "unicorn", "oxc", "effecttsgo"],
		jsPlugins: [
			{ name: "anti-slop", specifier: "./tools/oxlint/anti-slop/index.ts" },
			{ name: "anti-slop-effect", specifier: "./tools/oxlint/anti-slop/effect/index.ts" },
			{ name: "shadcn", specifier: "@shadcn/lint" },
		],
		categories: {
			correctness: "error",
		},
		rules: {
			"oxc/no-accumulating-spread": "error",
			"effecttsgo/schema-sync": "off",
			"anti-slop-effect/no-run-sync-schema": "error",
			"anti-slop-effect/no-nullish-absence": "error",
			"anti-slop/no-array-filter-map": "error",
			"anti-slop/no-reduce-accumulator-copy": "error",
			"anti-slop/no-chained-type-assertions": "error",
			"anti-slop/no-conditional-empty-object-spread": "error",
			"anti-slop/no-known-value-widening": "error",
			"anti-slop/no-module-mocking": "error",
			"anti-slop/no-object-parameters": "error",
			"anti-slop/no-reflect-apply": "error",
			"anti-slop/no-reflect-get": "error",
			"anti-slop/no-runtime-typeof": "error",
			"anti-slop/no-shape-in-symbol-names": "error",
			"anti-slop/no-unknown-parameters": "error",
			"anti-slop/no-unknown-returns": "error",
			"anti-slop/no-unknown-type-aliases": "error",
			"anti-slop/no-unsafe-dictionary-type": "error",
			"anti-slop/no-widen-then-assert": "error",
			"anti-slop/require-readable-spacing": "error",
			"anti-slop/require-safety-comment-for-type-assertion": "error",

			"typescript/no-explicit-any": "error",
		},
		overrides: [
			{
				// Better Auth writes this file, and `vpr schema:auth` would undo a change to it.
				files: ["apps/server/src/persistence/auth-schema.ts"],
				rules: { "effecttsgo/global-date": "off" },
			},
			{
				// Every effect/ui export is marked experimental, and the web client's HTTP, socket and
				// clipboard modules are marked unstable in effect 4.2.3, so both rules would flag each use.
				// The pinned effect version in apps/web/package.json is the guard.
				// The plays in tests/e2e drive that client, and the worker through effect/http.
				files: ["apps/web/**", "tests/e2e/**"],
				rules: {
					"effecttsgo/experimental-api-usage": "off",
					"effecttsgo/unstable-api-usage": "off",
				},
			},
			{
				// Classes stay on the @theme tokens in apps/web/src/style.css. @shadcn/lint reads only
				// class helper calls, so require-cn-class routes every `.class()` through `cn` or `cva`.
				files: ["apps/web/src/**"],
				rules: {
					"anti-slop-effect/require-cn-class": "error",
					"shadcn/no-arbitrary-values": "error",
					"shadcn/no-raw-colors": "error",
					"shadcn/no-unknown-classes": "error",
					"shadcn/require-static-classes": "error",
					"eslint/no-restricted-imports": ["error", { paths: [webCnRestriction] }],
				},
			},
			{
				// The browser never runs engine rules or holds Game/Setup; it renders from protocol views.
				files: ["apps/web/src/**"],
				excludeFiles: ["apps/web/src/**/*.test.ts"],
				rules: {
					"eslint/no-restricted-imports": [
						"error",
						{ paths: [webCnRestriction, webEngineRestriction] },
					],
				},
			},
			{
				// `canvas/` is a pure SVG board renderer and imports only `art/` and `lib/cn` from the other
				// web directories.
				files: ["apps/web/src/canvas/**"],
				excludeFiles: ["apps/web/src/canvas/**/*.test.ts"],
				rules: {
					"eslint/no-restricted-imports": [
						"error",
						{
							paths: [webCnRestriction, webEngineRestriction],
							patterns: [
								{
									group: [
										"../app",
										"../app/**",
										"../components",
										"../components/**",
										"../connections",
										"../connections/**",
										"../audio",
										"../audio/**",
										"../lib/**",
										"!../lib/cn",
									],
									message:
										"`apps/web/src/canvas/` is a pure SVG board renderer and must not import from `app/`, `components/`, `connections/`, `audio/`, or `lib/` beyond `cn`.",
								},
							],
						},
					],
				},
			},
		],
		ignorePatterns: [
			".agent/**",
			".claude/**",
			".codex/**",
			".continue/**",
			".cursor/**",
			".gemini/**",
			".opencode/**",
			".pi/**",
			".roo/**",
			".windsurf/**",
			"tools/oxlint/anti-slop/**",

			".agents/**",
			"public/**",
			"**/node_modules/**",
			"**/dist/**",
			"**/coverage/**",
			"**/.vite/**",
			"**/.alchemy/**",
			"**/.wrangler/**",
		],
	},
	fmt: {
		useTabs: true,
		tabWidth: 2,
		printWidth: 100,
		singleQuote: false,
		trailingComma: "all",
		semi: false,
		arrowParens: "avoid",
		endOfLine: "lf",
		sortImports: {
			groups: [
				"type",
				"builtin",
				"external",
				["internal", "subpath"],
				["parent", "sibling", "index"],
				"style",
				"unknown",
			],
			newlinesBetween: false,
		},
		ignorePatterns: [
			".agent/**",
			".claude/**",
			".codex/**",
			".continue/**",
			".cursor/**",
			".gemini/**",
			".opencode/**",
			".pi/**",
			".roo/**",
			".windsurf/**",
			"tools/oxlint/anti-slop/**",

			".agents/**",
			"public/**",
			"pnpm-lock.yaml",
			"**/node_modules/**",
			"**/dist/**",
			"**/coverage/**",
			"**/.vite/**",
			"**/.alchemy/**",
			"**/.wrangler/**",
		],
	},
})
