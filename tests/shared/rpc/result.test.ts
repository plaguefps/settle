import { describe, expect } from "bun:test"
import { Cause, Effect } from "effect"
import * as S from "effect/Schema"
import {
	InvalidActionError,
	InsufficientResourcesError,
	NotYourTurnError,
} from "@/shared/errors/game"
import { RoomNotFoundError, StartGameError } from "@/shared/errors/lobby"
import { decodePlayActionResult } from "@/shared/rpc"
import {
	isPlayActionHintError,
	NoActiveSessionError,
	PlayActionErrorSchema,
	RpcSystemError,
	LobbyRpcErrorSchema,
	type RpcDomainError,
} from "@/shared/rpc/errors"
import { formatRpcError, getErrorPresentation, isUserActionError } from "@/shared/rpc/presentation"
import {
	decodeRpcResult,
	encodeRpcFailure,
	isRpcErr,
	isRpcOk,
	runAgentRpc,
	serializeRpcResult,
	unwrapRpc,
} from "@/shared/rpc/result"
import { it } from "../../alchemy-test"
import { rid, uid } from "../../helpers/test-ids"

describe("RpcResult encode/decode", () => {
	it("round-trips a successful void result", () => {
		const result = { _tag: "Ok" as const, value: undefined }
		const encoded = serializeRpcResult(S.Void, PlayActionErrorSchema, result)
		const decoded = decodeRpcResult(S.Void, PlayActionErrorSchema, encoded)
		expect(decoded).toEqual(result)
		expect(isRpcOk(decoded!)).toBe(true)
	})

	it("round-trips tagged domain errors", () => {
		const errors = [
			new InvalidActionError({ action: "roll_dice", phase: "playing", reason: "Already rolled" }),
			new NotYourTurnError({ playerId: uid("p1") }),
			new StartGameError({ isHost: false, currentPlayers: 2, requiredPlayers: 2 }),
			new RpcSystemError({ message: "boom" }),
		]

		for (const error of errors) {
			const result = { _tag: "Err" as const, error }
			const encoded = serializeRpcResult(S.Void, PlayActionErrorSchema, result)
			const decoded = decodeRpcResult(S.Void, PlayActionErrorSchema, encoded)
			expect(isRpcErr(decoded!)).toBe(true)
			if (isRpcErr(decoded!)) {
				expect(decoded.error._tag).toBe(error._tag)
				expect(formatRpcError(decoded.error as RpcDomainError)).toBe(error.message)
			}
		}
	})

	it("round-trips lobby errors with the lobby schema", () => {
		const error = new RoomNotFoundError({ roomId: rid("room-1") })
		const encoded = serializeRpcResult(S.Void, LobbyRpcErrorSchema, { _tag: "Err", error })
		const decoded = decodeRpcResult(S.Void, LobbyRpcErrorSchema, encoded)
		expect(isRpcErr(decoded!)).toBe(true)
		if (isRpcErr(decoded!)) {
			expect(decoded.error._tag).toBe("RoomNotFoundError")
		}
	})

	it("decodes playAction results from wire payloads", () => {
		const encoded = serializeRpcResult(S.Void, PlayActionErrorSchema, {
			_tag: "Err",
			error: new NotYourTurnError({ playerId: uid("u1") }),
		})
		const decoded = decodePlayActionResult(encoded)
		expect(isRpcErr(decoded!)).toBe(true)
	})
})

describe("runAgentRpc", () => {
	it("maps Effect failures to RpcErr", async () => {
		const result = await runAgentRpc(
			S.Void,
			PlayActionErrorSchema,
			Effect.gen(function* () {
				return yield* new InvalidActionError({
					action: "end_turn",
					phase: "playing",
					reason: "Not allowed",
				})
			}),
		).pipe(Effect.runPromise)

		expect(result._tag).toBe("Err")
		if (result._tag === "Err") {
			expect(result.error._tag).toBe("InvalidActionError")
		}
	})

	it("maps unknown failures to RpcSystemError", () => {
		const result = encodeRpcFailure(Cause.die(new Error("defect")), PlayActionErrorSchema)
		const message = "message" in result.error ? result.error.message : ""
		expect({
			tag: result._tag,
			errorTag: result.error._tag,
			firstLine: String(message).split("\n")[0],
		}).toEqual({
			tag: "Err",
			errorTag: "RpcSystemError",
			firstLine: "Error: defect",
		})
	})

	it("encodes failures with the method error schema", async () => {
		const result = await runAgentRpc(
			S.Void,
			LobbyRpcErrorSchema,
			Effect.gen(function* () {
				return yield* new RoomNotFoundError({ roomId: rid("room-1") })
			}),
		).pipe(Effect.runPromise)

		expect(result._tag).toBe("Err")
		if (result._tag === "Err") {
			expect(result.error._tag).toBe("RoomNotFoundError")
		}
	})
})

describe("unwrapRpc", () => {
	it("returns the success value", async () => {
		const wire = serializeRpcResult(S.Void, LobbyRpcErrorSchema, { _tag: "Ok", value: undefined })
		await unwrapRpc(wire, S.Void, LobbyRpcErrorSchema, "failed")
	})

	it("throws domain errors", () => {
		const error = new RoomNotFoundError({ roomId: rid("room-1") })
		const wire = serializeRpcResult(S.Void, LobbyRpcErrorSchema, { _tag: "Err", error })
		return expect(unwrapRpc(wire, S.Void, LobbyRpcErrorSchema, "failed")).rejects.toThrow(error)
	})

	it("throws RpcSystemError for malformed payloads", () => {
		return expect(unwrapRpc(null, S.Void, LobbyRpcErrorSchema, "failed")).rejects.toThrow(
			RpcSystemError,
		)
	})

	it("awaits promises before decoding", async () => {
		const wire = serializeRpcResult(S.Void, LobbyRpcErrorSchema, { _tag: "Ok", value: undefined })
		await unwrapRpc(Promise.resolve(wire), S.Void, LobbyRpcErrorSchema, "failed")
	})

	it("fails when given an unresolved stub promise shape", () => {
		return expect(
			unwrapRpc(Promise.resolve({ not: "rpc" }), S.Void, LobbyRpcErrorSchema, "failed"),
		).rejects.toThrow(RpcSystemError)
	})
})

describe("presentation", () => {
	it("defaults new play-action errors to hints via toast-only exclusion", () => {
		expect(isPlayActionHintError("InvalidActionError")).toBe(true)
		expect(isPlayActionHintError("NoActiveSessionError")).toBe(false)
		expect(isPlayActionHintError("BoardGenerationError")).toBe(false)
		expect(isPlayActionHintError("RpcSystemError")).toBe(false)
	})

	it("classifies expected player mistakes as hints", () => {
		const error = new InsufficientResourcesError({
			needed: { ore: 3 },
			have: { lumber: 0, brick: 0, wool: 0, grain: 0, ore: 1 },
		})
		expect(isUserActionError(error)).toBe(true)
		expect(getErrorPresentation(error)).toBe("hint")
	})

	it("classifies infrastructure failures as toasts", () => {
		const sessionError = new NoActiveSessionError({
			action: "roll_dice",
			phase: "playing",
		})
		expect(isUserActionError(sessionError)).toBe(false)
		expect(getErrorPresentation(sessionError)).toBe("toast")
		expect(getErrorPresentation(new RpcSystemError({ message: "x" }))).toBe("toast")
		expect(formatRpcError(new RoomNotFoundError({ roomId: rid("x") }))).toContain("Room")
	})
})

describe("decodePlayActionResult", () => {
	it("returns null for malformed payloads", () => {
		expect(decodePlayActionResult({ message: "legacy" })).toBeNull()
		expect(decodePlayActionResult(null)).toBeNull()
	})

	it("accepts Ok results", () => {
		const encoded = serializeRpcResult(S.Void, PlayActionErrorSchema, {
			_tag: "Ok",
			value: undefined,
		})
		const decoded = decodePlayActionResult(encoded)
		expect(isRpcOk(decoded!)).toBe(true)
	})
})
