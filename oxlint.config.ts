import { defineConfig } from "oxlint"

export default defineConfig({
	plugins: ["typescript", "unicorn", "oxc"],
	categories: {
		correctness: "error",
	},
	rules: {
		"typescript/no-explicit-any": "error",
	},
	ignorePatterns: [
		".agents/**",
		"public/**",
		"**/node_modules/**",
		"**/dist/**",
		"**/coverage/**",
		"**/.turbo/**",
		"**/.alchemy/**",
		"**/.wrangler/**",
	],
})
