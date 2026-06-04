/** Domain error payload sent over WebSocket error envelopes. */
export type WireDomainError = {
	readonly _tag: string
	readonly message: string
}

/** Minimum tagged error shape accepted for outbound WebSocket error envelopes. */
export type WireTaggedError = {
	readonly _tag: string
	readonly message?: string
}

export function isWireTaggedError(error: unknown): error is WireTaggedError {
	return typeof error === "object" && error !== null && "_tag" in error
}

/** Maps a tagged domain error into the wire payload shape. */
export function toWireDomainError<E extends WireTaggedError>(error: E): WireDomainError {
	return {
		_tag: error._tag,
		message: error.message ?? "An error occurred",
	}
}

/** Coerces an unknown wire payload into a displayable domain error. */
export function asWireDomainError(error: unknown): WireDomainError | null {
	return isWireTaggedError(error) ? toWireDomainError(error) : null
}
