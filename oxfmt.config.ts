import { defineConfig } from "oxfmt"

export default defineConfig({
	useTabs: true,
	tabWidth: 2,
	printWidth: 100,
	singleQuote: false,
	trailingComma: "all",
	semi: false,
	arrowParens: "avoid",
	endOfLine: "lf",
	ignorePatterns: [
		".agents/**",
		"public/**",
		"bun.lock",
		"skills-lock.json",
		"**/node_modules/**",
		"**/dist/**",
		"**/coverage/**",
		"**/.turbo/**",
		"**/.alchemy/**",
		"**/.wrangler/**",
	],
})
