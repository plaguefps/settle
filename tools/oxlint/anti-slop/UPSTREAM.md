# Anti-slop provenance

- Source repository: https://github.com/PlagueFPS/skills
- Source commit: `5eb7354d2d0f063d7b3d703711bbbbc2e6cb77f6`
- Source directory: `install-anti-slop/assets/anti-slop`
- Source Git tree: `a7831feb0c097943ac813ddcb1367e26eef52da5`
- Installed directory: `tools/oxlint/anti-slop`
- Generic entrypoint: `index.ts`
- Optional Effect entrypoint: `effect/index.ts`

All bundled files were verified byte-for-byte against the clean source checkout. The installed rules and vendor files have no intentional deviations. This provenance file is the only addition.

The generic plugin's 18 rules and native `oxc/no-accumulating-spread` rule are enabled at error severity. The Effect plugin is bundled but not registered: no workspace currently declares a direct `effect` dependency. Existing Effect diagnostics continue through `@effect/tsgo`.

The optional Effect service-import rule checks relative project imports; package-alias imports are not enforced.

Oxlint and Oxfmt exclude the vendored directory to preserve upstream assets. The root tsrs configuration retains its existing application/tooling scope; it does not include the vendored plugin sources.

The nested `vendor/eslint-stylistic/LICENSE` and `vendor/eslint-stylistic/UPSTREAM.md` retain their original license and provenance.

## Known typecheck limitation

An additional standalone check of the vendor sources with this repository's `noUncheckedIndexedAccess: true` reports `TS2322` at `shared/dictionary-types.ts:201`: the indexed `unsafeMembers[0]` expression includes `undefined` in its inferred type. The surrounding condition checks that the array is nonempty, but indexed-access narrowing does not encode that fact. No vendor code or compiler strictness was changed to suppress the diagnostic. The repository's configured typecheck and lint commands pass.
