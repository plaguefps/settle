/**
 * Removes duplicate single-line JSDoc blocks immediately above exports
 * (keeps the first comment when two appear in a row).
 */

import fs from "node:fs"
import path from "node:path"

const ROOT = path.join(import.meta.dir, "..", "src")

function walk(dir: string, files: string[] = []): string[] {
	for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
		const p = path.join(dir, ent.name)
		if (ent.isDirectory()) walk(p, files)
		else if (/\.(ts|tsx)$/.test(ent.name) && !ent.name.endsWith(".gen.ts")) files.push(p)
	}
	return files
}

const jsdocRe = /^\s*\/\*\*.*\*\/\s*$/

function isExportLine(line: string): boolean {
	const t = line.trim()
	return /^export\s+(?:default\s+)?(?:async\s+)?(?:function|class|interface|type|enum|const)\s+\w+/.test(
		t,
	)
}

function processFile(filePath: string): number {
	const lines = fs.readFileSync(filePath, "utf8").split("\n")
	let removed = 0
	const out: string[] = []

	for (let i = 0; i < lines.length; i++) {
		if (!isExportLine(lines[i]!)) {
			out.push(lines[i]!)
			continue
		}

		const docs: number[] = []
		let j = out.length - 1
		while (j >= 0 && out[j]!.trim() === "") j--
		while (j >= 0 && jsdocRe.test(out[j]!)) {
			docs.unshift(j)
			j--
			while (j >= 0 && out[j]!.trim() === "") j--
		}

		if (docs.length > 1) {
			for (let k = docs.length - 1; k >= 1; k--) {
				out.splice(docs[k]!, 1)
				removed++
			}
		}

		out.push(lines[i]!)
	}

	if (removed > 0) {
		fs.writeFileSync(filePath, out.join("\n"))
		console.log(`-${removed} ${path.relative(path.join(import.meta.dir, ".."), filePath)}`)
	}
	return removed
}

let total = 0
for (const file of walk(ROOT)) total += processFile(file)
console.log(`\nRemoved ${total} duplicate JSDoc blocks.`)
