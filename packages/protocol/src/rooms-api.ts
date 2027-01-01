// oxlint-disable effecttsgo/unstable-api-usage -- effect/http-api is marked unstable in effect 4.2.3; the operator chose HttpApi for the room endpoints.
import { Match, Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiMiddleware } from "effect/http-api"
import {
	ClaimedSeat,
	ClaimSeat,
	CreatedRoom,
	RoomCode,
	roomCodePattern,
	type RoomRefusal,
} from "./room"

type RoomNotFoundBrand = { readonly brand: unique symbol }

type MalformedRequestBrand = { readonly brand: unique symbol }

type ForbiddenOriginBrand = { readonly brand: unique symbol }

type RoomConflictBrand = { readonly brand: unique symbol }

type RoomUnavailableBrand = { readonly brand: unique symbol }

/*
 * Each refusal travels as exactly `{ "kind": ... }`; the class only picks the status.
 * Together the classes cover every `RoomRefusal` kind.
 */

/** 404: no room has this code, or no route matches the request. */
export class RoomNotFound extends Schema.Error<RoomNotFound, RoomNotFoundBrand>("RoomNotFound")(
	{ kind: Schema.Literals(["no-room", "not-found"]) },
	{ httpApiStatus: 404 },
) {}

/** 400: the request or the stored secret it produced cannot be read. */
export class MalformedRequest extends Schema.Error<MalformedRequest, MalformedRequestBrand>(
	"MalformedRequest",
)({ kind: Schema.Literal("malformed") }, { httpApiStatus: 400 }) {}

/** 403: the request's `Origin` is not the site it was sent to. */
export class ForbiddenOrigin extends Schema.Error<ForbiddenOrigin, ForbiddenOriginBrand>(
	"ForbiddenOrigin",
)({ kind: Schema.Literal("forbidden-origin") }, { httpApiStatus: 403 }) {}

/** 409: the room's state refuses the request. */
export class RoomConflict extends Schema.Error<RoomConflict, RoomConflictBrand>("RoomConflict")(
	{
		kind: Schema.Literals([
			"room-exists",
			"seat-taken",
			"started",
			"ambiguous-seat",
			"no-seat",
			"moved",
		]),
	},
	{ httpApiStatus: 409 },
) {}

/** 503: the room's stored record cannot be read. */
export class RoomUnavailable extends Schema.Error<RoomUnavailable, RoomUnavailableBrand>(
	"RoomUnavailable",
)({ kind: Schema.Literal("room-unavailable") }, { httpApiStatus: 503 }) {}

/** The error for each refusal kind, which also fixes its status. */
export const refusalError = ({ kind }: RoomRefusal) =>
	Match.value(kind).pipe(
		Match.when("no-room", () => RoomNotFound.make({ kind: "no-room" })),
		Match.when("not-found", () => RoomNotFound.make({ kind: "not-found" })),
		Match.when("malformed", () => MalformedRequest.make({ kind: "malformed" })),
		Match.when("forbidden-origin", () => ForbiddenOrigin.make({ kind: "forbidden-origin" })),
		Match.when("room-unavailable", () => RoomUnavailable.make({ kind: "room-unavailable" })),
		Match.orElse(kind => RoomConflict.make({ kind })),
	)

/** Refusals either endpoint may answer with besides the origin check's. */
const refusals = [RoomNotFound, MalformedRequest, RoomConflict, RoomUnavailable] as const

/**
 * Refuses a request whose `Origin` is not the host it was sent to, before the
 * endpoint reads its body. The socket upgrade is not an API endpoint; the room
 * checks its origin itself.
 */
export class SameOrigin extends HttpApiMiddleware.Service<SameOrigin>()("settle/SameOrigin", {
	error: ForbiddenOrigin,
}) {}

/**
 * Room code segment as a router constraint, so a malformed code matches no
 * route and is refused as `not-found` before any other check.
 */
const code = `:code(${roomCodePattern})` as const

export class RoomsGroup extends HttpApiGroup.make("rooms")
	.add(
		/** Creates a room; the caller holds seat A, which hosts it. */
		HttpApiEndpoint.post("create", "/api/rooms", {
			success: CreatedRoom,
			error: refusals,
		}),
	)
	.add(
		/**
		 * Claims the lowest free seat. The body still names a seat for older
		 * clients; a browser that already holds a seat here gets it back, and so does
		 * an account, whichever browser it joins from.
		 */
		HttpApiEndpoint.post("claim", `/api/rooms/${code}/seats`, {
			params: { code: RoomCode },
			payload: ClaimSeat,
			success: ClaimedSeat,
			error: refusals,
		}),
	)
	.add(
		/**
		 * Takes the caller's seat in a finished game on to the room of the next one, with their name.
		 * The host's first call creates that room, by the rules of this game. Nobody else can: until
		 * then, and while the game runs, the answer is `no-room`. Calling it again changes nothing. It is
		 * `moved` for a player whose account already took its seat there from another browser.
		 */
		HttpApiEndpoint.post("next", `/api/rooms/${code}/next`, {
			params: { code: RoomCode },
			success: ClaimedSeat,
			error: refusals,
		}),
	)
	.middleware(SameOrigin) {}

/** The room HTTP endpoints. The server is built from it and the web client derived from it. */
export class RoomsApi extends HttpApi.make("settle-rooms").add(RoomsGroup) {}
