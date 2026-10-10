import type { Resource, ResourceHand } from "@/shared/game/types"
import type { UserId } from "@/shared/types/ids"
import fc from "fast-check"
import { INITIAL_BANK_STOCK_PER_RESOURCE } from "@/shared/game/trading/trade"
import { RESOURCES } from "@/shared/game/types"
import { uid } from "./test-ids"

export const resourceArb: fc.Arbitrary<Resource> = fc.constantFrom(...RESOURCES)

export const resourceHandArb: fc.Arbitrary<ResourceHand> = fc.record({
	lumber: fc.nat(),
	brick: fc.nat(),
	wool: fc.nat(),
	grain: fc.nat(),
	ore: fc.nat(),
})

export const boundedResourceHandArb: fc.Arbitrary<ResourceHand> = fc.record({
	lumber: fc.nat({ max: INITIAL_BANK_STOCK_PER_RESOURCE }),
	brick: fc.nat({ max: INITIAL_BANK_STOCK_PER_RESOURCE }),
	wool: fc.nat({ max: INITIAL_BANK_STOCK_PER_RESOURCE }),
	grain: fc.nat({ max: INITIAL_BANK_STOCK_PER_RESOURCE }),
	ore: fc.nat({ max: INITIAL_BANK_STOCK_PER_RESOURCE }),
})

export const partialHandArb: fc.Arbitrary<Partial<ResourceHand>> = fc.record(
	{
		lumber: fc.nat(),
		brick: fc.nat(),
		wool: fc.nat(),
		grain: fc.nat(),
		ore: fc.nat(),
	},
	{ requiredKeys: [] },
)

export const boundedPartialHandArb: fc.Arbitrary<Partial<ResourceHand>> = fc.record(
	{
		lumber: fc.nat({ max: INITIAL_BANK_STOCK_PER_RESOURCE }),
		brick: fc.nat({ max: INITIAL_BANK_STOCK_PER_RESOURCE }),
		wool: fc.nat({ max: INITIAL_BANK_STOCK_PER_RESOURCE }),
		grain: fc.nat({ max: INITIAL_BANK_STOCK_PER_RESOURCE }),
		ore: fc.nat({ max: INITIAL_BANK_STOCK_PER_RESOURCE }),
	},
	{ requiredKeys: [] },
)

export function userIdArb(prefix = "p"): fc.Arbitrary<UserId> {
	return fc.integer({ min: 1, max: 1_000_000 }).map(n => uid(`${prefix}${n}`))
}

export function distinctUserIdsArb(count: number): fc.Arbitrary<UserId[]> {
	return fc
		.uniqueArray(fc.integer({ min: 1, max: 1_000_000 }), {
			minLength: count,
			maxLength: count,
		})
		.map(ns => ns.map(n => uid(`u${n}`)))
}
