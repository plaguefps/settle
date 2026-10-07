import * as Alchemy from "alchemy"
import * as Cloudflare from "alchemy/Cloudflare"
import * as Effect from "effect/Effect"

export const Website = Cloudflare.Website.Vite("Website", {
	name: "settle",
	main: "src/backend/server.ts",
	env: {
		USER_SESSION: Cloudflare.DurableObject("UserSession"),
		GAME_ROOM: Cloudflare.DurableObject("GameRoom"),
		LOBBY_REGISTRY: Cloudflare.DurableObject("LobbyRegistry"),
	},
})

export default Alchemy.Stack(
	"settle",
	{
		providers: Cloudflare.providers(),
		state: Cloudflare.state(),
	},
	Effect.gen(function* () {
		const website = yield* Website
		return {
			url: website.url.as<string>(),
		}
	}),
)
