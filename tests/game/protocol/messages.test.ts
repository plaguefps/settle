import { describe, expect, it } from "bun:test"
import { Cause, Exit, Option } from "effect"
import * as S from "effect/Schema"
import { UserId } from "@/errors/lobby"
import {
	createEnvelope,
	decodeGameAction,
	decodeMessage,
	RequestId,
} from "@/game/protocol/messages"

describe("createEnvelope", () => {
	it("builds a versioned wire envelope", () => {
		const id = RequestId.make("req-1")
		expect(createEnvelope("action", "toggle_ready", {}, id)).toEqual({
			v: 1,
			type: "action",
			name: "toggle_ready",
			payload: {},
			requestId: id,
		})
	})
})

describe("decodeGameAction", () => {
	it("accepts valid lobby actions", () => {
		const exit = decodeGameAction({ type: "toggle_ready" })
		expect(Exit.isSuccess(exit)).toBe(true)
		if (Exit.isFailure(exit)) return
		expect(exit.value).toEqual({ type: "toggle_ready" })
	})

	it("merges payload fields into the action", () => {
		const exit = decodeGameAction({ type: "build_road", edgeId: 12 })
		expect(Exit.isSuccess(exit)).toBe(true)
		if (Exit.isFailure(exit)) return
		expect(exit.value).toEqual({ type: "build_road", edgeId: 12 })
	})

	it("parses kick_player with target id in lobby", () => {
		const playerId = UserId.make("p2")
		const exit = decodeGameAction({ type: "kick_player", playerId })
		expect(Exit.isSuccess(exit)).toBe(true)
		if (Exit.isFailure(exit)) return
		expect(exit.value).toEqual({ type: "kick_player", playerId })
	})

	it("returns SchemaError for malformed payloads", () => {
		const exit = decodeGameAction({ type: "build_road", edgeId: "not-a-number" })
		expect(Exit.isFailure(exit)).toBe(true)
		if (Exit.isSuccess(exit)) return
		const error = Cause.findErrorOption(exit.cause)
		expect(Option.isSome(error)).toBe(true)
		if (Option.isNone(error)) return
		expect(S.isSchemaError(error.value)).toBe(true)
		expect(error.value.message).toContain("Expected number")
	})
})

describe("decodeMessage", () => {
	it("parses a valid JSON envelope", () => {
		const raw = JSON.stringify(createEnvelope("event", "state_update", { phase: "lobby" }))
		const exit = decodeMessage(JSON.parse(raw))
		expect(Exit.isSuccess(exit)).toBe(true)
		if (Exit.isFailure(exit)) return
		expect(exit.value).toEqual({
			v: 1,
			type: "event",
			name: "state_update",
			payload: { phase: "lobby" },
			requestId: undefined,
		})
	})

	it("fails for non-object input", () => {
		const exit = decodeMessage("{not json")
		expect(Exit.isFailure(exit)).toBe(true)
	})

	it("fails when envelope schema does not match", () => {
		const exit = decodeMessage({ v: 2, type: "action", name: "x", payload: {} })
		expect(Exit.isFailure(exit)).toBe(true)
		if (Exit.isSuccess(exit)) return
		const error = Cause.findErrorOption(exit.cause)
		expect(Option.isSome(error)).toBe(true)
		if (Option.isNone(error)) return
		expect(S.isSchemaError(error.value)).toBe(true)
		expect(error.value.message).toContain("Expected 1")
	})
})
