import { useState } from "react"

/**
 * Run `onChange` when `value` changes (React's adjust-state-while-rendering pattern).
 * Compiler-safe alternative to synchronous setState inside useEffect.
 */
export function useOnChange<T>(value: T, onChange: (prev: T, next: T) => void): void {
	const [prev, setPrev] = useState(value)
	if (!Object.is(value, prev)) {
		setPrev(value)
		onChange(prev, value)
	}
}

/** Invoke `fn` when `active` transitions from false to true. */
export function useWhenBecomesTrue(active: boolean, fn: () => void): void {
	useOnChange(active, (wasActive, isActive) => {
		if (!wasActive && isActive) fn()
	})
}

/** Invoke `reset` when `active` transitions from true to false. */
export function useResetWhenFalse(active: boolean, reset: () => void): void {
	useOnChange(active, (wasActive, isActive) => {
		if (wasActive && !isActive) reset()
	})
}

/** Keep state in sync with a pure derivation of the previous value. */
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
