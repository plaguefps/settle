import { ensureGuestIdentityFn } from "@/shared/server-functions/ensure-guest-identity"

export const guestIdentityQueryKey = ["guest-identity"] as const

/** Shared guest mint/resolve so concurrent subscribers share one in-flight request. */
export const guestIdentityQueryOptions = () => ({
	queryKey: guestIdentityQueryKey,
	queryFn: () => ensureGuestIdentityFn(),
	staleTime: Number.POSITIVE_INFINITY,
	retry: false,
})
