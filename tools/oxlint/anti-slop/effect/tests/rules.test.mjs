import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = fileURLToPath(new URL("../../../../../", import.meta.url));
const imports = 'import { Effect, Schema, Option, pipe } from "effect";';
const decode = 'Schema.decodeUnknownEffect(Schema.Number)("bad")';

const schemaCases = [
	["review-nested", `${imports} Effect.runSync(${decode});`, 1],
	["review-method-pipe", `${imports} ${decode}.pipe(Effect.runSync);`, 1],
	["review-function-pipe", `${imports} pipe(${decode}, Effect.runSync);`, 1],
	[
		"decode-as-stage",
		`${imports} pipe("bad", Schema.decodeUnknownEffect(Schema.Number), Effect.runSync);`,
		1,
	],
	[
		"method-decode-stage",
		`${imports} value.pipe(Schema.decodeEffect(Schema.Number), Effect.runSync);`,
		1,
	],
	["encode", `${imports} Effect.runSync(Schema.encodeEffect(Schema.Number)(1));`, 1],
	[
		"encode-pipe",
		`${imports} Schema.encodeUnknownEffect(Schema.Number)(1).pipe(Effect.runSync);`,
		1,
	],
	[
		"named-imports",
		'import { runSync as run } from "effect/Effect"; import { decodeUnknownEffect as decode, Number } from "effect/Schema"; run(decode(Number)("bad"));',
		1,
	],
	[
		"namespace-aliases",
		'import * as E from "effect/Effect"; import * as S from "effect/Schema"; E.runSync(S.decodeEffect(S.Number)(1));',
		1,
	],
	[
		"root-namespace",
		'import * as Fx from "effect"; Fx.Effect.runSync(Fx.Schema.decodeEffect(Fx.Schema.Number)(1));',
		1,
	],
	[
		"const-aliases",
		`${imports} const decode = Schema.decodeEffect(Schema.Number); const pending = decode(1); const run = Effect.runSync; run(pending);`,
		1,
	],
	["mapped-effect", `${imports} Effect.runSync(${decode}.pipe(Effect.map(x => x)));`, 1],
	["curried-map", `${imports} Effect.runSync(Effect.map(x => x)(${decode}));`, 1],
	["data-first-map", `${imports} Effect.runSync(Effect.map(${decode}, x => x));`, 1],
	[
		"mapping-error-is-not-handling",
		`${imports} ${decode}.pipe(Effect.mapError(x => x), Effect.runSync);`,
		1,
	],
	[
		"wrong-catch-tag",
		`${imports} ${decode}.pipe(Effect.catchTag("DifferentError", () => Effect.succeed(1)), Effect.runSync);`,
		1,
	],
	[
		"root-aliases",
		'import { Effect as E, Schema as S } from "effect"; E.runSync(S.decodeUnknownEffect(S.Number)("bad"));',
		1,
	],
	["sync-decode", `${imports} Schema.decodeUnknownSync(Schema.Number)("bad");`, 0],
	["explicit-defect", `${imports} ${decode}.pipe(Effect.orDie, Effect.runSync);`, 0],
	["nested-defect", `${imports} Effect.runSync(Effect.orDie(${decode}));`, 0],
	["result", `${imports} ${decode}.pipe(Effect.result, Effect.runSync);`, 0],
	["exit-runner", `${imports} Effect.runSyncExit(${decode});`, 0],
	[
		"catch-schema-error",
		`${imports} ${decode}.pipe(Effect.catchTag("SchemaError", () => Effect.succeed(1)), Effect.runSync);`,
		0,
	],
	[
		"catch-tags",
		`${imports} ${decode}.pipe(Effect.catchTags({SchemaError: () => Effect.succeed(1)}), Effect.runSync);`,
		0,
	],
	["catch-all", `${imports} Effect.runSync(Effect.catch(${decode}, () => Effect.succeed(1)));`, 0],
	[
		"handled-then-new-decode",
		`${imports} pipe(${decode}, Effect.orDie, Schema.decodeEffect(Schema.Number), Effect.runSync);`,
		1,
	],
	["effect-shadow", `${imports} function f(Effect) { return Effect.runSync(${decode}); }`, 0],
	[
		"schema-shadow",
		`${imports} function f(Schema) { return Effect.runSync(Schema.decodeEffect(schema)(1)); }`,
		0,
	],
	[
		"unrelated-import",
		'import { Effect, Schema } from "another-library"; Effect.runSync(Schema.decodeEffect(schema)(1));',
		0,
	],
	["unrelated-runner", `${imports} other.runSync(${decode});`, 0],
];

const optionCases = [
	[
		"review-coast",
		`${imports} const next = Option.getOrUndefined(Array.findFirst(coastal, predicate)); if (next === undefined) throw new Error("Base coast is disconnected");`,
		2,
	],
	["null-return", "function find() { return null; }", 1],
	["undefined-return", "function find() { return undefined; }", 1],
	["void-zero", "const missing = void 0;", 1],
	["nullish-type", "type Missing = string | null | undefined;", 2],
	["optional-property", "type Item = {value?: number};", 1],
	["optional-parameter", "function find(value?: number) {}", 1],
	["optional-tuple", "type Item = [value?: number];", 1],
	["optional-class-field", "class Item { value?: number; }", 1],
	[
		"conversion-alias",
		'import { getOrUndefined as unwrap } from "effect/Option"; const value = unwrap(option);',
		1,
	],
	["conversion-pipe", `${imports} const value = option.pipe(Option.getOrUndefined);`, 1],
	["conversion-function-pipe", `${imports} const value = pipe(option, Option.getOrUndefined);`, 1],
	[
		"conversion-before-later-stage",
		`${imports} document.consume(option.pipe(Option.getOrUndefined, process));`,
		1,
	],
	["internal-sink", `${imports} consume(Option.getOrUndefined(option));`, 1],
	[
		"workspace-sink",
		`${imports} import { consume } from "@settle/protocol"; consume(Option.getOrUndefined(option));`,
		1,
	],
	["raw-null-at-boundary", "document.consume(null);", 1],
	["raw-undefined-at-boundary", "document.consume(undefined);", 1],
	["nullable-schema", `${imports} const item = Schema.NullOr(Schema.String);`, 1],
	["optional-schema", `${imports} const item = Schema.optionalKey(Schema.String);`, 1],
	[
		"optional-encoded-boundary",
		`${imports} const item = Schema.OptionFromOptionalKey(Schema.String);`,
		0,
	],
	["get-or-null", `${imports} const item = Option.getOrNull(option);`, 1],
	[
		"option-model",
		`${imports} type Item = {value: Option.Option<number>}; const value = Option.none(); Option.match(value, {onNone: () => 0, onSome: x => x});`,
		0,
	],
	[
		"external-source-wrapped",
		`${imports} const value = Option.fromNullishOr(localStorage.getItem("item"));`,
		0,
	],
	["external-argument", `${imports} document.consume(Option.getOrUndefined(option));`, 0],
	[
		"external-object-property",
		`${imports} import { consume } from "third-party"; consume({value: Option.getOrUndefined(option)});`,
		0,
	],
	["external-piped-value", `${imports} document.consume(option.pipe(Option.getOrUndefined));`, 0],
	[
		"external-global-shadowed",
		`${imports} function f(document) { document.consume(Option.getOrUndefined(option)); }`,
		1,
	],
	["option-shadowed", `${imports} function f(Option) { return Option.getOrUndefined(option); }`, 0],
	["property-name", "const value = {undefined: 1}; value.undefined;", 0],
	["undefined-shadowed", "function f(undefined) { return undefined; }", 0],
	["void-function", "function log(): void { return; }", 0],
];

const classCases = [
	["literal", 'h.div.class("p-4 text-sm");', 1],
	["template", "h.div.class(`p-4 ${size}`);", 1],
	["concatenation", 'h.div.class("p-4 " + size);', 1],
	["conditional-branch", 'h.div.class(open ? cn("p-4") : "p-2");', 1],
	["local-constant", 'const panel = "p-4"; h.div.class(panel);', 1],
	["chained-builder", 'h.section.attr("id", "x").class("p-4");', 1],
	["class-name-assignment", 'element.className = "block size-full";', 1],
	["cn-call", 'import { cn } from "cn"; h.div.class(cn("p-4 text-sm"));', 0],
	["variant-call", 'h.div.class(button({ intent: "primary" }));', 0],
	["cn-constant", 'import { cn } from "cn"; const panel = cn("p-4"); h.div.class(panel);', 0],
	["imported-constant", 'import { focusRing } from "./styles"; h.div.class(focusRing);', 0],
	["parameter", "const view = (classes) => h.div.class(classes);", 0],
	["cn-assignment", 'import { cn } from "cn"; element.className = cn("block");', 0],
	["other-method", 'list.add("p-4"); element.id = "board";', 0],
];

for (const threads of [1, 4]) {
	for (const [rule, cases] of [
		["no-run-sync-schema", schemaCases],
		["no-nullish-absence", optionCases],
		["require-cn-class", classCases],
	]) {
		test(`${rule} rejects regressions and accepts boundaries with ${threads} workers`, () => {
			const directory = mkdtempSync(join(tmpdir(), "settle-effect-rules-"));
			try {
				const config = join(directory, "config.json");
				writeFileSync(
					config,
					JSON.stringify({
						categories: { correctness: "off" },
						jsPlugins: [
							{
								name: "anti-slop-effect",
								specifier: resolve(root, "tools/oxlint/anti-slop/effect/index.ts"),
							},
						],
						rules: { [`anti-slop-effect/${rule}`]: "error" },
					}),
				);
				const paths = cases.map(([name, code]) => {
					const path = join(directory, `${name}.ts`);
					writeFileSync(path, code);
					return path;
				});
				const result = spawnSync(
					resolve(root, "node_modules/.bin/vp"),
					[
						"lint",
						"-c",
						config,
						"--no-ignore",
						"--threads",
						String(threads),
						"-f",
						"json",
						...paths,
					],
					{ cwd: root, encoding: "utf8" },
				);
				assert.equal(result.status, 1, String(result.error ?? "") + result.stdout + result.stderr);
				const output = JSON.parse(result.stdout);
				assert.equal(output.number_of_files, cases.length);
				for (const [name, , expected] of cases) {
					const diagnostics = output.diagnostics.filter(
						(d) => basename(d.filename) === `${name}.ts`,
					);
					assert.equal(diagnostics.length, expected, `${name}: ${JSON.stringify(diagnostics)}`);
					for (const diagnostic of diagnostics) {
						assert.equal(diagnostic.code, `anti-slop-effect(${rule})`);
						assert.match(
							diagnostic.message,
							{
								"no-run-sync-schema": /Schema\.decodeUnknownSync/,
								"no-nullish-absence": /Option/,
								"require-cn-class": /cn\(\.\.\.\)/,
							}[rule],
						);
					}
				}
			} finally {
				rmSync(directory, { recursive: true, force: true });
			}
		});
	}
}

test("local rule implementations pass the strict TypeScript checker", () => {
	const directory = mkdtempSync(join(tmpdir(), "settle-effect-rule-types-"));
	try {
		const files = [
			"rules/no-run-sync-schema.ts",
			"rules/no-nullish-absence.ts",
			"rules/require-cn-class.ts",
			"shared/imports.ts",
		].map((path) => resolve(root, "tools/oxlint/anti-slop/effect", path));
		const project = join(directory, "tsconfig.json");
		const config = join(directory, "config.json");
		writeFileSync(
			project,
			JSON.stringify({ extends: resolve(root, "packages/tsconfig/base.json"), include: files }),
		);
		writeFileSync(config, JSON.stringify({ categories: { correctness: "off" } }));
		const result = spawnSync(
			resolve(root, "node_modules/.bin/vp"),
			[
				"lint",
				"-c",
				config,
				"--no-ignore",
				"--type-aware",
				"--type-check",
				"--tsconfig",
				project,
				"-f",
				"json",
				...files,
			],
			{ cwd: root, encoding: "utf8" },
		);
		assert.equal(result.status, 0, String(result.error ?? "") + result.stdout + result.stderr);
		assert.deepEqual(JSON.parse(result.stdout).diagnostics, []);
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});
