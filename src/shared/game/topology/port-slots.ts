/**
 * Fixed harbor positions on the standard 19-hex island (pointy-top, rows 3-4-5-4-3).
 * Each port spans two settlement vertices; buildings on either vertex use the harbor.
 *
 * Row index r in {@link HEX_COORDS}: -2 = top row, +2 = bottom row.
 */
export const PORT_SLOTS: readonly { readonly intersectionIds: readonly [number, number] }[] = [
	// 1. Top row, left hex: top tip + top-left tip
	{ intersectionIds: [5, 4] },
	// 2. Top row, between middle and right hex: middle top tip + shared corner
	{ intersectionIds: [9, 6] },
	// 3. Right of top-row right hex: shared corner with row 2 + row-2 right top tip
	{ intersectionIds: [11, 22] },
	// 4. Left of row-2 left hex: west coast (shared corner with row 3 + SW water tip)
	{ intersectionIds: [16, 17] },
	// 5. Row 3, right of right hex: top-right + bottom-right tips
	{ intersectionIds: [35, 36] },
	// 6. Row 4, left of left hex: shared corner rows 3–4 + bottom-left tip
	{ intersectionIds: [26, 40] },
	// 7. Row 4, bottom-right of right hex: bottom-right tip + shared corner rows 4–5
	{ intersectionIds: [45, 46] },
	// 8. Bottom row, left hex: bottom + bottom-left tips
	{ intersectionIds: [48, 49] },
	// 9. Bottom row, middle hex: bottom tip + shared corner with right hex
	{ intersectionIds: [51, 50] },
] as const

/** Port slot count. */
export const PORT_SLOT_COUNT = PORT_SLOTS.length
