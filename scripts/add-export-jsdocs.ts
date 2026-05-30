/**
 * Adds concise JSDoc blocks above exported symbols that lack documentation.
 * Skips generated files and re-exports (`export {` / `export type {`).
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

function hasJsdocAbove(lines: string[], index: number): boolean {
	let j = index - 1
	while (j >= 0 && lines[j]?.trim() === "") j--
	if (j < 0) return false
	const line = lines[j]
	if (!line) return false
	const trimmed = line.trim()
	if (/^\/\*\*[\s\S]*\*\/$/.test(trimmed)) return true
	if (trimmed === "*/") {
		while (j >= 0 && !lines[j]?.includes("/**")) j--
		return j >= 0
	}
	return false
}

function splitWords(name: string): string[] {
	return name
		.replace(/([a-z])([A-Z])/g, "$1 $2")
		.replace(/_/g, " ")
		.toLowerCase()
		.split(/\s+/)
		.filter(Boolean)
}

function describeConst(name: string): string {
	const words = splitWords(name)
	if (words.length === 0) return `Value for \`${name}\`.`
	const joined = words.join(" ")
	if (name === name.toUpperCase() || name.includes("_")) {
		return `${capitalize(joined)}.`
	}
	return `${capitalize(joined)}.`
}

function describeType(name: string): string {
	const words = splitWords(name)
	return `${capitalize(words.join(" "))}.`
}

function describeFunction(name: string, isHook: boolean): string {
	if (isHook) {
		return `React hook for ${splitWords(name.replace(/^use/, "")).join(" ")}.`
	}
	const words = splitWords(name)
	if (words[0] === "handle") {
		return `Applies the \`${words.slice(1).join(" ")}\` action to game state.`
	}
	if (words[0] === "assert") {
		return `Throws if ${words.slice(1).join(" ")} is not satisfied.`
	}
	if (words[0] === "get" || words[0] === "fetch") {
		return `Returns ${words.slice(1).join(" ")}.`
	}
	if (words[0] === "is" || words[0] === "has" || words[0] === "can") {
		return `True when ${words.slice(1).join(" ")}.`
	}
	if (words[0] === "compute" || words[0] === "calculate") {
		return `Computes ${words.slice(1).join(" ")}.`
	}
	if (words[0] === "pick" || words[0] === "choose") {
		return `Selects ${words.slice(1).join(" ")}.`
	}
	if (words[0] === "create" || words[0] === "build" || words[0] === "make") {
		return `${capitalize(words.join(" "))}.`
	}
	if (words[0] === "to") {
		return `Converts to ${words.slice(1).join(" ")}.`
	}
	if (words[0] === "parse") {
		return `Parses ${words.slice(1).join(" ")}.`
	}
	if (words[0] === "format") {
		return `Formats ${words.slice(1).join(" ")}.`
	}
	if (words[0] === "draw") {
		return `Draws ${words.slice(1).join(" ")} on the board canvas.`
	}
	return `${capitalize(words.join(" "))}.`
}

function describeClass(name: string): string {
	const words = splitWords(name)
	if (words[words.length - 1] === "error") {
		return `${capitalize(words.join(" "))} tagged error.`
	}
	return `${capitalize(words.join(" "))}.`
}

function describeComponent(name: string): string {
	const words = splitWords(name)
	return `UI for ${words.join(" ")}.`
}

function capitalize(s: string): string {
	if (!s) return s
	return s.charAt(0).toUpperCase() + s.slice(1)
}

function jsdocLine(text: string): string {
	return `/** ${text} */`
}

function processFile(filePath: string): number {
	const rel = path.relative(path.join(import.meta.dir, ".."), filePath)
	const lines = fs.readFileSync(filePath, "utf8").split("\n")
	const isTsx = filePath.endsWith(".tsx")
	let added = 0
	const out: string[] = []

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]!
		const trimmed = line.trim()

		if (trimmed.startsWith("export {") || trimmed.startsWith("export type {")) {
			out.push(line)
			continue
		}

		const exportMatch = trimmed.match(
			/^export\s+(?:default\s+)?(?:async\s+)?(?:function|class|interface|type|enum|const)\s+(\w+)/,
		)
		if (exportMatch && !hasJsdocAbove(lines, i)) {
			const name = exportMatch[1]!
			let doc: string
			if (trimmed.includes("class ")) {
				doc = describeClass(name)
			} else if (trimmed.includes("interface ") || trimmed.includes("type ")) {
				doc = describeType(name)
			} else if (trimmed.includes("const ")) {
				doc = describeConst(name)
			} else if (trimmed.includes("function ")) {
				const isHook =
					name.startsWith("use") && name.length > 3 && name[3]!.toUpperCase() === name[3]
				const isComponent = isTsx && /^[A-Z]/.test(name)
				doc = isComponent ? describeComponent(name) : describeFunction(name, isHook)
			} else {
				doc = describeType(name)
			}

			const indent = line.match(/^(\s*)/)?.[1] ?? ""
			out.push(`${indent}${jsdocLine(doc)}`)
			added++
		}
		out.push(line)
	}

	if (added > 0) {
		fs.writeFileSync(filePath, out.join("\n"))
		console.log(`+${added} ${rel}`)
	}
	return added
}

let total = 0
for (const file of walk(ROOT)) {
	total += processFile(file)
}
console.log(`\nAdded ${total} JSDoc blocks.`)
