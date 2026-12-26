#!/usr/bin/env bash
# Installs `sqld`, the database server `vpr dev` runs, at a fixed version, on a Linux CI runner.
# On your own machine use Turso's installer, which README.md names.
set -euo pipefail

bin="$HOME/.turso"

mkdir -p "$bin"
curl -sSfL --retry 3 "https://github.com/tursodatabase/libsql/releases/download/libsql-server-v0.24.32/libsql-server-x86_64-unknown-linux-gnu.tar.xz" |
	tar -xJ -C "$bin" --strip-components=1 libsql-server-x86_64-unknown-linux-gnu/sqld

echo "$bin" >> "${GITHUB_PATH:-/dev/null}"
