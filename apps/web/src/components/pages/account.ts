import { Account, AccountsApi, authPath, RoomCode, SignInProvider } from "@settle/protocol"
import { Array, Effect, Layer, Match, Option, Schema } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { HttpApiClient } from "effect/http-api"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Query, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { cn } from "../../lib/cn"
import { pressable } from "../ui/pressable"
import { button } from "../ui/styles"

const providerNames = { discord: "Discord" } as const satisfies Record<SignInProvider, string>

/** What to tell a player whose sign-in came back with `error`, as Better Auth names it. */
export const signInErrorText = (error: string) =>
	Match.value(error).pipe(
		Match.when("access_denied", () => "Sign-in was cancelled. You can still play as a guest."),
		Match.when(
			"email_not_found",
			() =>
				"That account has no email address, which signing in needs. You can still play as a guest.",
		),
		Match.orElse(() => "Sign-in did not work. Try again, or play as a guest."),
	)

/** How long a request about the account may take. */
const requestTimeout = "10 seconds"

/** The query every change of account refetches. */
const AccountTag = Query.Tag("account")

/** Who this browser is signed in as, and how it could sign in. */
export class CurrentAccount extends Query.Service<CurrentAccount>()("accounts/Current", {
	args: { origin: Schema.String },
	success: Schema.Struct({
		account: Schema.Option(Account),
		providers: Schema.Array(SignInProvider),
	}),
	error: Schema.Literal("unavailable"),
	staleTime: "1 minute",
	tags: [AccountTag],
}) {}

export const currentAccountLayer = CurrentAccount.toLayer(
	Effect.gen(function* () {
		const client = yield* HttpClient.HttpClient

		return ({ origin }) =>
			HttpApiClient.make(AccountsApi, { baseUrl: origin }).pipe(
				Effect.flatMap(({ accounts }) => accounts.current()),
				Effect.timeout(requestTimeout),
				Effect.mapError(() => "unavailable" as const),
				Effect.provideService(HttpClient.HttpClient, client),
			)
	}),
)

export const AccountMessage = UiSchema.TaggedEnum({
	ClickedSignIn: { provider: SignInProvider },
	/** The browser is on its way to the provider. */
	LeftToSignIn: {},
	FailedSignIn: {},
	ClickedSignOut: {},
	SignedOut: {},
	FailedSignOut: {},
})

/** Posts `body` to one of Better Auth's own routes. */
const post = (url: string, body: Schema.Json) =>
	HttpClientRequest.post(url).pipe(
		HttpClientRequest.bodyJsonUnsafe(body),
		HttpClient.execute,
		Effect.flatMap(HttpClientResponse.filterStatusOk),
		Effect.timeout(requestTimeout),
	)

/** Leaves for the provider, which sends the browser back to the page it left. */
export class SignIn extends Command.Service<SignIn>()("accounts/SignIn", {
	args: { origin: Schema.String, page: Schema.String, provider: SignInProvider },
	success: AccountMessage,
}) {}

export const signInLayer = SignIn.toLayer(
	Effect.gen(function* () {
		const client = yield* HttpClient.HttpClient

		return ({ origin, page, provider }) =>
			post(`${origin}${authPath}/sign-in/social`, {
				provider,
				callbackURL: `${origin}${page}`,
				// In full, because on a preview it is another site that sends the browser back.
				errorCallbackURL: `${origin}${page}`,
			}).pipe(
				Effect.flatMap(HttpClientResponse.schemaBodyJson(Schema.Struct({ url: Schema.String }))),
				Effect.flatMap(({ url }) => Effect.sync(() => window.location.assign(url))),
				Effect.match({
					onSuccess: () => AccountMessage.LeftToSignIn(),
					onFailure: () => AccountMessage.FailedSignIn(),
				}),
				Effect.provideService(HttpClient.HttpClient, client),
			)
	}),
)

export class SignOut extends Command.Service<SignOut>()("accounts/SignOut", {
	args: { origin: Schema.String },
	success: AccountMessage,
	invalidates: () => [AccountTag],
}) {}

export const signOutLayer = SignOut.toLayer(
	Effect.gen(function* () {
		const client = yield* HttpClient.HttpClient

		return ({ origin }) =>
			post(`${origin}${authPath}/sign-out`, {}).pipe(
				Effect.match({
					onSuccess: () => AccountMessage.SignedOut(),
					onFailure: () => AccountMessage.FailedSignOut(),
				}),
				Effect.provideService(HttpClient.HttpClient, client),
			)
	}),
)

export const AccountEvents = UiSchema.TaggedEnum({
	Failed: { text: Schema.String },
})

/**
 * Who is signed in, or the ways to sign in. Playing needs neither, so nothing
 * shows while the answer is on its way or if none comes. Its line keeps its
 * height all the same, so that nothing below it moves.
 */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a component is called with the parent's h, as Effect UI defines it.
export const AccountStatusNoDeps = Html.component({
	name: "AccountStatus",
	props: Schema.Struct({ origin: Schema.String, code: Schema.Option(RoomCode) }),
	model: Schema.Struct({}),
	message: AccountMessage,
	events: AccountEvents,
	queries: {
		current: { query: CurrentAccount, args: ({ props }) => ({ origin: props.origin }) },
	},
}).make({
	init: () => ({}),
	update: {
		ClickedSignIn: ($, { provider }) =>
			$.run(
				SignIn.make({
					origin: $.props.origin,
					page: Option.match($.props.code, { onNone: () => "/", onSome: code => `/r/${code}` }),
					provider,
				}),
			),
		LeftToSignIn: $ => $.model,
		FailedSignIn: $ => $.emit(AccountEvents.Failed({ text: signInErrorText("unreachable") })),
		ClickedSignOut: $ => $.run(SignOut.make({ origin: $.props.origin })),
		SignedOut: $ => $.model,
		FailedSignOut: $ =>
			$.emit(AccountEvents.Failed({ text: "Could not sign you out. Try again." })),
	},
	view: h =>
		h.div
			.attr("data-slot", "account")
			.class(cn("mt-4 flex min-h-11 max-w-90 items-center"))
			.children(
				...AsyncResult.value(h.queries.current).pipe(
					Option.match({
						onNone: () => [],
						onSome: ({ account, providers }) =>
							Option.match(account, {
								onNone: () =>
									Array.map(providers, provider =>
										pressable({
											element: h.button
												.key(provider)
												.id(`sign-in-${provider}`)
												// Its words, not its edge, line up with the text above.
												.class(cn(button({ tone: "quiet" }), "-ml-5")),
											disabled: h.isRunning(SignIn),
											onPress: AccountMessage.ClickedSignIn({ provider }),
										}).children(`Sign in with ${providerNames[provider]}`),
									),
								onSome: ({ name }) => [
									h.p
										.key("name")
										.class(cn("min-w-0 truncate"))
										.children("Signed in as ", h.b.children(name)),
									pressable({
										element: h.button
											.key("sign-out")
											.id("sign-out")
											.class(cn(button({ tone: "quiet" }), "flex-none")),
										disabled: h.isRunning(SignOut),
										onPress: AccountMessage.ClickedSignOut(),
									}).children("Sign out"),
								],
							}),
					}),
				),
			),
})

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a component's call signature is Effect UI's.
export const AccountStatus = AccountStatusNoDeps.pipe(
	Component.provide(Layer.mergeAll(currentAccountLayer, signInLayer, signOutLayer)),
)
