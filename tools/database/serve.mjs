/* oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-fetch, effecttsgo/global-console,
   effecttsgo/strict-boolean-expressions --
   `vpr dev` runs this as a process of its own, so it uses Node alone. */
// The accounts database under `vpr dev`: Turso's own server over a SQLite file in the working
// directory's `.alchemy`, on a free port, so that checkouts never share one. It asks for no password,
// so it listens to this machine alone. `turso dev` runs the same server, but opens it to the network.
import { spawn } from "node:child_process"
import { mkdirSync } from "node:fs"
import { resolve } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { freePort } from "../devtools/servers.mjs"

const directory = resolve(".alchemy/accounts")

mkdirSync(directory, { recursive: true })

const port = await freePort()

const address = `127.0.0.1:${port}`

const server = spawn(
	"sqld",
	["--no-welcome", "--http-listen-addr", address, "--db-path", directory],
	{ stdio: ["ignore", "ignore", "inherit"] },
)

server.on("error", () => {
	console.error(
		"`vpr dev` keeps accounts in a local database, which needs `sqld`. Turso's installer has it:\n  curl -sSfL https://get.tur.so/install.sh | bash",
	)
	process.exit(1)
})

server.on("exit", code => process.exit(code ?? 1))

for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.kill(signal))

const url = `http://${address}`

const healthy = () =>
	fetch(`${url}/health`).then(
		response => response.ok,
		() => false,
	)

while (!(await healthy())) await sleep(50)

// The stack waits for this line.
console.log(url)
