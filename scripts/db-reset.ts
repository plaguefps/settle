import { execSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const drizzleDir = "src/backend/db/drizzle"
const initSqlName = "0000_init.sql"
const initSqlPath = join(drizzleDir, initSqlName)
const metaDir = join(drizzleDir, "meta")

function syncJournalTag(tag: string) {
	const journalPath = join(metaDir, "_journal.json")
	if (!existsSync(journalPath)) {
		return
	}

	const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
		entries: Array<{ tag: string }>
	}

	if (journal.entries[0]) {
		journal.entries[0].tag = tag
	}

	writeFileSync(journalPath, `${JSON.stringify(journal, null, "\t")}\n`)
}

function makeMigrationIdempotent(sql: string): string {
	return sql
		.replaceAll("CREATE TABLE `", "CREATE TABLE IF NOT EXISTS `")
		.replaceAll("CREATE UNIQUE INDEX `", "CREATE UNIQUE INDEX IF NOT EXISTS `")
		.replaceAll("CREATE INDEX `", "CREATE INDEX IF NOT EXISTS `")
}

function regenerateMigrationFromSchema() {
	for (const file of readdirSync(drizzleDir)) {
		if (file.endsWith(".sql")) {
			rmSync(join(drizzleDir, file))
		}
	}

	rmSync(metaDir, { recursive: true, force: true })
	execSync("bun run db:generate", { stdio: "inherit" })

	const generatedSql = readdirSync(drizzleDir).filter(file => file.endsWith(".sql"))
	if (generatedSql.length === 0) {
		throw new Error("db:generate produced no migration SQL after clearing drizzle output")
	}

	const [generatedName] = generatedSql
	if (!generatedName) {
		throw new Error("db:generate produced no migration SQL after clearing drizzle output")
	}

	const generatedPath = join(drizzleDir, generatedName)
	if (generatedName !== initSqlName) {
		renameSync(generatedPath, initSqlPath)
		syncJournalTag("0000_init")
	}

	const migrationSql = readFileSync(initSqlPath, "utf8")
	writeFileSync(initSqlPath, makeMigrationIdempotent(migrationSql))
}

regenerateMigrationFromSchema()

console.log(`Regenerated migration ${initSqlPath}`)
