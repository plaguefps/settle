# Anti-slop provenance

- Source repository: https://github.com/PlagueFPS/skills
- Source commit: `5eb7354d2d0f063d7b3d703711bbbbc2e6cb77f6`
- Source directory: `install-anti-slop/assets/anti-slop`
- Source Git tree: `a7831feb0c097943ac813ddcb1367e26eef52da5`
- Installed directory: `tools/oxlint/anti-slop`
- Generic entrypoint: `index.ts`
- Optional Effect entrypoint: `effect/index.ts`

The original bundled files were verified byte-for-byte against the clean source checkout. Local additions now extend the Effect plugin with the rules and tests below. Existing upstream rules remain unchanged. The shared lexical resolver now accepts every identifier AST position, so the new rules can resolve bindings without type assertions.

The generic plugin's 18 rules and native `oxc/no-accumulating-spread` rule are enabled at error severity. The Effect plugin is registered with the local rules below at error severity; `require-cn-class` applies to `apps/web/src` only. The other optional Effect rules remain disabled. Existing Effect diagnostics continue through `@effect/tsgo`.

The optional Effect service-import rule checks relative project imports; package-alias imports are not enforced.

Oxlint and Oxfmt exclude the vendored directory to preserve upstream assets. The root tsrs configuration retains its existing application/tooling scope; it does not include the vendored plugin sources.

The nested `vendor/eslint-stylistic/LICENSE` and `vendor/eslint-stylistic/UPSTREAM.md` retain their original license and provenance.

## Known typecheck limitation

An additional standalone check of the vendor sources with this repository's `noUncheckedIndexedAccess: true` reports `TS2322` at `shared/dictionary-types.ts:201`: the indexed `unsafeMembers[0]` expression includes `undefined` in its inferred type. The surrounding condition checks that the array is nonempty, but indexed-access narrowing does not encode that fact. No vendor code or compiler strictness was changed to suppress the diagnostic. The repository's configured typecheck and lint commands pass.

## Local Effect rules

| Rule | Enforcement |
| --- | --- |
| `no-run-sync-schema` | Rejects unhandled Schema decode or encode Effects executed immediately with `Effect.runSync`, including nested calls, method pipelines, and `pipe`. Use a synchronous Schema codec at an intentional synchronous boundary, or handle the Effect failure. |
| `require-cn-class` | Rejects plain class text (a string, template, concatenation, or a local constant holding one) passed to an Effect UI `.class()` call or assigned to `className`. Wrap it in `cn(...)` or a `cva` variant so `@shadcn/lint` reads it. Imported names and parameters are trusted. |
| `no-nullish-absence` | Rejects explicit nullish values and types, optional domain properties, parameters, and nullish Schema combinators, and internal `Option.getOrUndefined` conversions. Keep absence in `Option`. |

The rules resolve imports, local constant aliases, and lexical shadowing. The absence rule permits `Option.getOrUndefined` directly in a recognizable external API call or its argument object. The conversion must remain at that boundary. Unknown external callback contracts require a narrow, reviewed suppression instead of an implicit exception.

These are syntax and binding checks, not a TypeScript dataflow proof. They cannot infer nullable returns from every external method or follow values through arbitrary wrappers and modules. Callback failure handlers are recognized by their explicit Effect operators. Tests cover the reviewed failures, pipelines, aliases, shadowing, legitimate failure handling, boundary conversions, and multiple files under different worker counts.

Run `pnpm test:lint` to test the rules through the installed Oxlint CLI. `pnpm test` includes this check. The normal `pnpm lint` and `pnpm check` commands enforce both rules on application and package source. Vendored tooling remains excluded from the application rule policy because its AST and lint APIs use nullish node fields.

The existing `effecttsgo/schema-sync` preference is disabled because it contradicts the supported synchronous Schema boundary. The new rule rejects the fallible Effect plus `runSync` workaround while allowing an explicit `decodeSync` or `decodeUnknownSync` decision.
