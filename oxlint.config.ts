import { recommended } from "@effect/tsgo/oxlint-presets"
import { defineConfig } from "oxlint"

export default defineConfig({
	extends: [recommended],
	plugins: ["typescript", "unicorn", "oxc", "effecttsgo"],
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
