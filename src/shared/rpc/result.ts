import { Cause, Effect, Exit, Option } from "effect"
import * as S from "effect/Schema"
import {
	LobbyRpcErrorSchema,
	RpcSystemError,
	type LobbyRpcError,
	type RpcDomainError,
} from "@/shared/rpc/errors"

const rpcOkTag = "Ok" as const
const rpcErrTag = "Err" as const

/** Successful RPC branch. */
export const RpcOkSchema = <A extends S.Top>(valueSchema: A) =>
	S.Struct({
		_tag: S.Literal(rpcOkTag),
		value: valueSchema,
	})

/** Failed RPC branch. */
export const RpcErrSchema = <E extends S.Top>(errorSchema: E) =>
	S.Struct({
		_tag: S.Literal(rpcErrTag),
		error: errorSchema,
	})

/** Discriminated union for DO RPC method results. */
export const RpcResultSchema = <A extends S.Top, E extends S.Top>(valueSchema: A, errorSchema: E) =>
	S.Union([RpcOkSchema(valueSchema), RpcErrSchema(errorSchema)])

export type RpcTaggedError = { readonly _tag: string }

export type RpcResult<A, E extends RpcTaggedError = RpcDomainError> =
	| { readonly _tag: typeof rpcOkTag; readonly value: A }
	| { readonly _tag: typeof rpcErrTag; readonly error: E }

export type RpcOk<A> = Extract<RpcResult<A>, { _tag: typeof rpcOkTag }>
export type RpcErr<E extends RpcTaggedError = RpcDomainError> = Extract<
	RpcResult<unknown, E>,
	{ _tag: typeof rpcErrTag }
>

/** JSON-safe RPC payload crossing a DO or HTTP transport boundary. */
export type RpcWirePayload<_A extends S.Top = S.Top, _E extends S.Top = S.Top> =
	| { readonly _tag: typeof rpcOkTag; readonly value: unknown }
	| {
			readonly _tag: typeof rpcErrTag
			readonly error: { readonly _tag: string } & Record<string, unknown>
	  }

export function isRpcOk<A>(
	result: RpcResult<A> | RpcWirePayload<S.Top, S.Top> | null | undefined,
): result is RpcOk<A> {
	return result?._tag === rpcOkTag
}

export function isRpcErr<E extends RpcTaggedError = RpcDomainError>(
	result: RpcResult<unknown, E> | RpcWirePayload<S.Top, S.Top> | null | undefined,
): result is RpcErr<E> {
	return result?._tag === rpcErrTag
}

function encodeDomainError<E extends S.Top>(
	errorSchema: E,
	raw: unknown,
): E["Type"] | RpcSystemError {
	const codec = S.toCodecJson(errorSchema)
	const decodedExit = Effect.runSyncExit(
		S.decodeUnknownEffect(codec)(raw) as Effect.Effect<E["Type"], unknown, never>,
	)
	if (Exit.isSuccess(decodedExit)) {
		return decodedExit.value
	}

	const message = raw instanceof Error ? raw.message : "An unexpected error occurred"
	return new RpcSystemError({ message })
}

/** Maps an unknown throw into a typed lobby RPC error (domain decode or {@link RpcSystemError}). */
export function asLobbyRpcError(error: unknown): LobbyRpcError {
	return encodeDomainError(LobbyRpcErrorSchema, error) as LobbyRpcError
}

function defectMessage(cause: Cause.Cause<unknown>): string {
	const error = Cause.findErrorOption(cause)
	if (Option.isSome(error)) {
		if (error.value instanceof Error) return error.value.message
		if (typeof error.value === "string") return error.value
	}

	return Cause.pretty(cause)
}

/** Maps an Effect failure into an {@link RpcErr}. */
export function encodeRpcFailure<E extends S.Top>(
	cause: Cause.Cause<unknown>,
	errorSchema: E,
): RpcErr<RpcTaggedError> {
	const error = Cause.findErrorOption(cause)
	if (Option.isSome(error)) {
		return {
			_tag: rpcErrTag,
			error: encodeDomainError(errorSchema, error.value) as RpcTaggedError,
		}
	}

	return {
		_tag: rpcErrTag,
		error: new RpcSystemError({ message: defectMessage(cause) }),
	}
}

/** Serializes a decoded RPC result to a JSON-safe wire payload. */
export function serializeRpcResult<A extends S.Top, E extends S.Top>(
	valueSchema: A,
	errorSchema: E,
	result: RpcResult<unknown, RpcTaggedError>,
): RpcWirePayload<A, E> {
	const codec = S.toCodecJson(RpcResultSchema(valueSchema, errorSchema))
	return Effect.runSync(
		S.encodeUnknownEffect(codec)(result) as Effect.Effect<RpcWirePayload<A, E>, never, never>,
	)
}

/** Runs an Effect and returns a serializable RPC wire payload (never throws). */
export function runAgentRpc<A extends S.Top, E extends S.Top, R>(
	valueSchema: A,
	errorSchema: E,
	effect: Effect.Effect<A["Type"], unknown, R>,
): Effect.Effect<RpcWirePayload<A, E>, never, R> {
	return effect.pipe(
		Effect.matchCauseEffect({
			onFailure: cause => Effect.succeed(encodeRpcFailure(cause, errorSchema)),
			onSuccess: value => Effect.succeed({ _tag: rpcOkTag, value }),
		}),
		Effect.map(result =>
			serializeRpcResult(valueSchema, errorSchema, result as RpcResult<unknown, RpcTaggedError>),
		),
	)
}

/** Runs an Effect inside a DO method and returns a serializable RPC wire payload. */
export async function runAgentRpcPromise<A extends S.Top, E extends S.Top, R>(
	valueSchema: A,
	errorSchema: E,
	effect: Effect.Effect<A["Type"], unknown, R>,
): Promise<RpcWirePayload<A, E>> {
	const wireEffect = runAgentRpc(valueSchema, errorSchema, effect) as Effect.Effect<
		RpcWirePayload<A, E>,
		never,
		never
	>
	return Effect.runPromise(wireEffect)
}

export function decodeRpcResult<A extends S.Top, E extends S.Top>(
	valueSchema: A,
	errorSchema: E,
	wire: unknown,
): RpcResult<A["Type"], RpcTaggedError> | null {
	const schema = RpcResultSchema(valueSchema, errorSchema)
	const codec = S.toCodecJson(schema)
	const exit = Effect.runSyncExit(
		S.decodeUnknownEffect(codec)(wire) as Effect.Effect<
			RpcResult<A["Type"], RpcTaggedError>,
			unknown,
			never
		>,
	)
	if (Exit.isFailure(exit)) return null
	return exit.value
}

/** Decodes a wire RPC payload (or Promise of one) or throws the domain error. */
export async function unwrapRpc<A extends S.Top, E extends S.Top>(
	wire: unknown,
	valueSchema: A,
	errorSchema: E,
	fallbackMessage: string,
): Promise<A["Type"]> {
	const resolved = await Promise.resolve(wire)
	const decoded = decodeRpcResult(valueSchema, errorSchema, resolved)
	if (!decoded) {
		throw new RpcSystemError({ message: fallbackMessage })
	}
	if (decoded._tag === rpcErrTag) {
		throw decoded.error
	}
	return decoded.value
}
