/* oxlint-disable effecttsgo/node-builtin-import, effecttsgo/new-promise --
   A byte pipe between Node's own sockets, for the browser journeys alone. */
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { createServer } from "node:https"
import { connect } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"

/** A throwaway certificate for this run alone. Node cannot sign one itself. */
const certificate = () => {
	const dir = mkdtempSync(join(tmpdir(), "settle-https-"))
	const [key, cert] = [join(dir, "key.pem"), join(dir, "cert.pem")]

	try {
		execFileSync(
			"openssl",
			// prettier-ignore
			["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost", "-keyout", key, "-out", cert],
			{ stdio: "pipe" },
		)

		return { key: readFileSync(key), cert: readFileSync(cert) }
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
}

/**
 * Serves the stack at `target` over https on a free loopback port, and returns
 * its origin. A seat is a `Secure` cookie. Chromium and Firefox keep one from
 * `http://localhost`, and WebKit does not.
 */
export const httpsFront = target => {
	const { hostname, port } = new URL(target)
	const server = createServer(certificate())

	// The bytes pass as they are, so the room sees the page's own Origin and Host.
	server.removeAllListeners("secureConnection")
	server.on("secureConnection", page => {
		const stack = connect(Number(port), hostname)

		page.pipe(stack).pipe(page)

		for (const [end, other] of [
			[page, stack],
			[stack, page],
		]) {
			end.on("error", () => other.destroy())
			end.on("close", () => other.destroy())
		}
	})

	return new Promise((resolve, reject) => {
		server.on("error", reject)
		server.listen(0, "127.0.0.1", () => {
			// It ends with the run.
			server.unref()
			resolve(`https://localhost:${server.address().port}`)
		})
	})
}
