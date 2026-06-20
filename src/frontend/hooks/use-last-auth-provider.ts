import { useSyncExternalStore } from "react"
import { getLastAuthProvider, type AuthProvider } from "@/shared/lib/last-auth-provider"

function subscribe(onStoreChange: () => void) {
	window.addEventListener("storage", onStoreChange)
	return () => window.removeEventListener("storage", onStoreChange)
}

function getSnapshot(): AuthProvider | null {
	return getLastAuthProvider()
}

/** Reactive last-used social auth provider for login button badges. */
export function useLastAuthProvider(): AuthProvider | null {
	return useSyncExternalStore(subscribe, getSnapshot, () => null)
}
