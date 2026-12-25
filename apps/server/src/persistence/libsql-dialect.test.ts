/* oxlint-disable effecttsgo/async-function -- Kysely's queries are promises. */
import { createClient } from "@libsql/client"
import { Array } from "effect"
import { Kysely } from "kysely"
import { afterAll, beforeEach, describe, expect, it } from "vite-plus/test"
import { libsqlDialect } from "./libsql-dialect"

interface Tables {
	readonly player: { readonly id: number; readonly name: string }
}

const client = createClient({ url: "file::memory:?cache=shared" })

const db = new Kysely<Tables>({ dialect: libsqlDialect(client) })

const names = async () => {
	const rows = await db.selectFrom("player").select("name").orderBy("id").execute()

	return Array.map(rows, row => row.name)
}

beforeEach(async () => {
	await client.execute("drop table if exists player")
	await client.execute("create table player (id integer primary key, name text not null)")
	await db.insertInto("player").values({ id: 1, name: "Ada" }).execute()
})

afterAll(() => client.close())

describe("libsqlDialect", () => {
	it("reports how many rows a statement changed", async () => {
		const result = await db.updateTable("player").set({ name: "Bo" }).executeTakeFirstOrThrow()

		expect(result.numUpdatedRows).toBe(1n)
		expect(await names()).toEqual(["Bo"])
	})

	it("keeps a transaction that finishes", async () => {
		await db.transaction().execute(async open => {
			await open.insertInto("player").values({ id: 2, name: "Bo" }).execute()
		})

		expect(await names()).toEqual(["Ada", "Bo"])
	})

	it("undoes a transaction that fails", async () => {
		const failing = db.transaction().execute(async open => {
			await open.insertInto("player").values({ id: 2, name: "Bo" }).execute()
			throw new Error("stop")
		})

		await expect(failing).rejects.toThrow("stop")
		expect(await names()).toEqual(["Ada"])
	})
})
