// oxlint-disable effecttsgo/unstable-api-usage -- effect/http-api is marked unstable in effect 4.2.3; the operator chose HttpApi for the endpoints.
import { Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"

/** What a browser may know of the account it is signed in to. */
export const Account = Schema.Struct({
	/** The name other players will see. */
	name: Schema.String,
})

export type Account = typeof Account.Type

/** Whom a player may sign in with. */
export const SignInProvider = Schema.Literals(["discord"])

export type SignInProvider = typeof SignInProvider.Type

export class AccountsGroup extends HttpApiGroup.make("accounts").add(
	/** The account the browser is signed in to, or null for a guest, and the ways to sign in. */
	HttpApiEndpoint.get("current", "/api/account", {
		success: Schema.Struct({
			account: Schema.OptionFromNullOr(Account),
			/** Only those this server holds credentials for. */
			providers: Schema.Array(SignInProvider),
		}),
	}),
) {}

/** The account endpoints. Better Auth serves the sign-in routes itself, under `authPath`. */
export class AccountsApi extends HttpApi.make("settle-accounts").add(AccountsGroup) {}

/** Where Better Auth's own routes live. */
export const authPath = "/api/auth"
