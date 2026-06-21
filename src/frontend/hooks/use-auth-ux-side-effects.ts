import { useEffect, useRef } from "react"
import { authClient } from "@/shared/lib/auth-client"
import {
	commitPendingAuthProvider,
	shouldCommitPendingProviderAfterSessionSettled,
} from "@/shared/lib/auth-provider-storage"

/** Runs auth UX side effects once at the app root after OAuth completes. */
export function useAuthUxSideEffects() {
	const { data: session, isPending } = authClient.useSession()
	const previousSessionRef = useRef<typeof session | undefined>(undefined)

	useEffect(() => {
		if (isPending) {
			return
		}

		const previousSession = previousSessionRef.current
		const nextSession = session ?? null
		previousSessionRef.current = nextSession

		if (shouldCommitPendingProviderAfterSessionSettled(previousSession, nextSession)) {
			commitPendingAuthProvider()
		}
	}, [session, isPending])
}
