import type { AuthProvider } from "@/shared/auth/social-providers"
import { useEffect, useState } from "react"
import {
	getLastAuthProvider,
	LAST_AUTH_PROVIDER_CHANGED_EVENT,
} from "@/shared/lib/auth-provider-storage"

/** Reactively tracks the last social provider the user signed in with. */
export function useLastAuthProvider(): AuthProvider | null {
	const [lastUsedProvider, setLastUsedProvider] = useState(() => getLastAuthProvider())

	useEffect(() => {
		function syncLastUsedProvider() {
			setLastUsedProvider(getLastAuthProvider())
		}

		window.addEventListener(LAST_AUTH_PROVIDER_CHANGED_EVENT, syncLastUsedProvider)
		return () => window.removeEventListener(LAST_AUTH_PROVIDER_CHANGED_EVENT, syncLastUsedProvider)
	}, [])

	return lastUsedProvider
}
