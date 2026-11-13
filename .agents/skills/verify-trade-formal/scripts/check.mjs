import { verify } from "../../verify-session-formal/scripts/lib/check.mjs"

await verify("trade", {
	module: "Trade",
	tests: ["negotiation.test.ts"],
	before: "(seat.id === offer.from ? -1 : 1)",
	after: "(seat.id === offer.from ? 1 : 1)",
	modelBefore: "![from] = @ - 1",
	modelAfter: "![from] = @ + 1",
})
