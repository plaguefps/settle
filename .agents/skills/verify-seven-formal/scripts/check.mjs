import { verify } from "../../verify-session-formal/scripts/lib/check.mjs"

await verify("seven", {
	module: "Seven",
	tests: ["seven.test.ts"],
	before: "nextHand[resource] -= decoded.success[resource]",
	after: "nextHand[resource] += decoded.success[resource]",
	modelBefore: "![Head(queue)] = @ - 4",
	modelAfter: "![Head(queue)] = @ + 4",
})
