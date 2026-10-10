import { useState } from "react"

export function useOnChange<T>(value: T, onChange: (prev: T, next: T) => void): void {
	const [prev, setPrev] = useState(value)
	if (!Object.is(value, prev)) {
		setPrev(value)
		onChange(prev, value)
	}
}

export function useWhenBecomesTrue(active: boolean, fn: () => void): void {
	useOnChange(active, (wasActive, isActive) => {
		if (!wasActive && isActive) fn()
	})
}

export function useResetWhenFalse(active: boolean, reset: () => void): void {
	useOnChange(active, (wasActive, isActive) => {
		if (wasActive && !isActive) reset()
	})
}

export function useSyncedDerivedState<T>(
	derive: (current: T) => T,
	initial: T,
	equals: (a: T, b: T) => boolean = Object.is,
): T {
	const [state, setState] = useState(initial)
	const next = derive(state)
	if (!equals(state, next)) {
		setState(next)
	}
	return equals(state, next) ? state : next
}
