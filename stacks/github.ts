import * as Alchemy from "alchemy"
import * as Cloudflare from "alchemy/Cloudflare"
import * as GitHub from "alchemy/GitHub"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"

const owner = "PlagueFPS"
const repository = "settle"

/** Worker secrets CI must receive. Values come from the admin deploy shell, never from this file. */
const appSecretNames = [
	"BETTER_AUTH_SECRET",
	"BETTER_AUTH_URL",
	"BETTER_AUTH_ALLOWED_HOSTS",
	"GOOGLE_CLIENT_ID",
	"GOOGLE_CLIENT_SECRET",
	"DISCORD_CLIENT_ID",
	"DISCORD_CLIENT_SECRET",
	"TURSO_DATABASE_URL",
	"TURSO_DATABASE_TOKEN",
] as const

export default Alchemy.Stack(
	"github",
	{
		providers: Layer.mergeAll(Cloudflare.providers(), GitHub.providers()),
		state: Cloudflare.state(),
	},
	Effect.gen(function* () {
		const { accountId } = yield* yield* Cloudflare.CloudflareEnvironment

		const apiToken = yield* Cloudflare.ApiToken.AccountApiToken("CIToken", {
			accountId,
			policies: [
				{
					effect: "allow",
					permissionGroups: [
						"Workers Scripts Write",
						"Secrets Store Write",
						"Workers Tail Read",
						"Account Settings Write",
					],
					resources: {
						[`com.cloudflare.api.account.${accountId}`]: "*",
					},
				},
			],
		})

		yield* GitHub.Secret("cf-api-token", {
			owner,
			repository,
			name: "CLOUDFLARE_API_TOKEN",
			value: apiToken.value,
		})

		yield* GitHub.Secret("cf-account-id", {
			owner,
			repository,
			name: "CLOUDFLARE_ACCOUNT_ID",
			value: Redacted.make(accountId),
		})

		yield* Effect.all(
			appSecretNames.map(name =>
				Effect.gen(function* () {
					const value = yield* Config.Redacted(name)
					yield* GitHub.Secret(name.toLowerCase().replaceAll("_", "-"), {
						owner,
						repository,
						name,
						value,
					})
				}),
			),
		)
	}),
)
