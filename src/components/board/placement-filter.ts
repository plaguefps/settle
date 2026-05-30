/** Placement key filter. */
export type PlacementKeyFilter = {
	skipPlacementKeys?: ReadonlySet<string>
	onlyPlacementKeys?: ReadonlySet<string>
}

/** Matches placement filter. */
export function matchesPlacementFilter(
	key: string,
	filter: PlacementKeyFilter | undefined,
): boolean {
	if (!filter) return true
	if (filter.onlyPlacementKeys) return filter.onlyPlacementKeys.has(key)
	if (filter.skipPlacementKeys?.has(key)) return false
	return true
}
