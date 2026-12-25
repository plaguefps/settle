/* oxlint-disable effecttsgo/async-function -- Kysely's driver interface is made of promises. */
import type { Client, InValue, Transaction } from "@libsql/client"
import { Option } from "effect"
import {
	type CompiledQuery,
	type DatabaseConnection,
	type Dialect,
	type Driver,
	type QueryResult,
	SqliteAdapter,
	SqliteIntrospector,
	SqliteQueryCompiler,
} from "kysely"

/** One caller's use of the client. Its statements join its transaction while it has one open. */
class LibsqlConnection implements DatabaseConnection {
	private transaction = Option.none<Transaction>()

	constructor(private readonly client: Client) {}

	async executeQuery<R>(query: CompiledQuery): Promise<QueryResult<R>> {
		const result = await Option.getOrElse(this.transaction, () => this.client).execute({
			sql: query.sql,
			// SAFETY: Kysely types parameters as unknown; libSQL itself refuses a value SQLite cannot hold.
			args: query.parameters as InValue[],
		})

		return {
			// SAFETY: a libSQL row reads by column name, which is the shape Kysely's caller asked for.
			rows: result.rows as R[],
			numAffectedRows: BigInt(result.rowsAffected),
			insertId: result.lastInsertRowid,
		}
	}

	// oxlint-disable-next-line require-yield -- Kysely requires the method, and libSQL has no cursor to stream from.
	async *streamQuery(): AsyncGenerator<never> {
		throw new Error("libSQL does not stream rows")
	}

	async begin() {
		this.transaction = Option.some(await this.client.transaction("write"))
	}

	async end(finish: (transaction: Transaction) => Promise<void>) {
		const transaction = Option.getOrThrow(this.transaction)
		this.transaction = Option.none()
		await finish(transaction)
	}
}

class LibsqlDriver implements Driver {
	constructor(private readonly client: Client) {}

	async init() {}

	async acquireConnection() {
		return new LibsqlConnection(this.client)
	}

	beginTransaction(connection: LibsqlConnection) {
		return connection.begin()
	}

	commitTransaction(connection: LibsqlConnection) {
		return connection.end(transaction => transaction.commit())
	}

	rollbackTransaction(connection: LibsqlConnection) {
		return connection.end(transaction => transaction.rollback())
	}

	async releaseConnection() {}

	/** Whoever opened the client closes it. */
	async destroy() {}
}

/** Kysely over a libSQL client, which is how Better Auth reaches Turso. */
export const libsqlDialect = (client: Client): Dialect => ({
	createAdapter: () => new SqliteAdapter(),
	createDriver: () => new LibsqlDriver(client),
	createIntrospector: db => new SqliteIntrospector(db),
	createQueryCompiler: () => new SqliteQueryCompiler(),
})
