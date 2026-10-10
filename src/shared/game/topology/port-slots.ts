export const PORT_SLOTS: readonly { readonly intersectionIds: readonly [number, number] }[] = [
	{ intersectionIds: [5, 4] },
	{ intersectionIds: [9, 6] },
	{ intersectionIds: [11, 22] },
	{ intersectionIds: [16, 17] },
	{ intersectionIds: [35, 36] },
	{ intersectionIds: [26, 40] },
	{ intersectionIds: [45, 46] },
	{ intersectionIds: [48, 49] },
	{ intersectionIds: [51, 50] },
] as const

export const PORT_SLOT_COUNT = PORT_SLOTS.length
