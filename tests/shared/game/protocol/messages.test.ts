import { describe, expect, it } from "bun:test"
import { Cause, Effect, Exit, Option } from "effect"
import * as S from "effect/Schema"
import { InvalidActionError } from "@/shared/errors/game"
import {
	createEnvelope,
	decodeGameAction,
	decodeMessage,
	parseGameAction,
	parseMessage,
} from "@/shared/game/protocol"
import { asRequestId } from "@/shared/types/ids"
import { uid } from "../../../helpers/test-ids"

describe("createEnvelope", () => {
	it("builds a versioned wire envelope", () => {
		const id = asRequestId("req-1")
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
		const playerId = uid("p2")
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

describe("parseGameAction", () => {
	it("merges envelope name and payload into a validated action", async () => {
		const action = await Effect.runPromise(parseGameAction("build_road", { edgeId: 12 }, "playing"))
		expect(action).toEqual({ type: "build_road", edgeId: 12 })
	})

	it("fails with InvalidActionError for malformed payloads", async () => {
		const exit = await Effect.runPromiseExit(
			parseGameAction("build_road", { edgeId: "not-a-number" }, "playing"),
		)
		expect(Exit.isFailure(exit)).toBe(true)
		if (Exit.isSuccess(exit)) return
		const error = Cause.findErrorOption(exit.cause)
		expect(Option.isSome(error)).toBe(true)
		if (Option.isNone(error)) return
		expect(error.value).toBeInstanceOf(InvalidActionError)
		expect(error.value.action).toBe("build_road")
		expect(error.value.phase).toBe("playing")
	})
})

describe("parseMessage", () => {
	it("parses a valid JSON string envelope", () => {
		const raw = JSON.stringify(createEnvelope("action", "toggle_ready", {}, asRequestId("req-1")))
		expect(parseMessage(raw)).toEqual({
			v: 1,
			type: "action",
			name: "toggle_ready",
			payload: {},
			requestId: asRequestId("req-1"),
		})
	})

	it("returns null for invalid JSON", () => {
		expect(parseMessage("{not json")).toBeNull()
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
		const exit = decodeMessage({ v: 2, type: "action", name: "x", [uid("payload")]: {} })
		expect(Exit.isFailure(exit)).toBe(true)
		if (Exit.isSuccess(exit)) return
		const error = Cause.findErrorOption(exit.cause)
		expect(Option.isSome(error)).toBe(true)
		if (Option.isNone(error)) return
		expect(S.isSchemaError(error.value)).toBe(true)
		expect(error.value.message).toContain("Expected 1")
	})
})
