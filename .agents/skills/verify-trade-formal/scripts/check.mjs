import { verify } from "../../verify-session-formal/scripts/lib/check.mjs"

await verify("trade", {
	module: "Trade",
	suites: [{ dir: "packages/game-engine", tests: ["src/negotiation.test.ts"] }],
	models: [
		{ name: "credit the offeror", before: "![1] = @ - t", after: "![1] = @ + t" },
		{
			name: "skip bait-and-switch term check",
			before: "/\\ t = AgreedTerm(p)",
			after: "/\\ t \\in OfferTerms",
		},
		{
			name: "skip auto-close on all-decline",
			before: 'IF \\A k \\in Respondents : nextResp[k] = "declined" THEN "closed" ELSE "offered"',
			after: '"offered"',
		},
	],
	sources: [
		{
			name: "credit the offeror",
			file: "packages/game-engine/src/game.ts",
			before: "(seat.id === offer.from ? -1 : 1)",
			after: "(seat.id === offer.from ? 1 : 1)",
			dir: "packages/game-engine",
			tests: ["src/negotiation.test.ts"],
			kills: [
				"supports open-table offers, acceptance, and atomic multi-resource payments for three and four seats",
			],
		},
		{
			name: "skip bait-and-switch term check",
			file: "packages/game-engine/src/game.ts",
			before: "if (Option.isNone(agreedTerms) || !termsEqual(attempt.terms, agreedTerms.value))",
			after: "if (Option.isNone(agreedTerms))",
			dir: "packages/game-engine",
			tests: ["src/negotiation.test.ts"],
			kills: ["protects against bait-and-switch on confirm and replaces offers atomically"],
		},
	],
})
