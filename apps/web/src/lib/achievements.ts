/** The tiers of an achievement that adds up over many games, the lowest first. */
export const tiers = ["bronze", "silver", "gold", "platinum", "diamond"] as const

export type Tier = (typeof tiers)[number]

type Earned =
	/** How many it takes for each of the {@link tiers}, over every game that counts. */
	| {
			readonly kind: "tiers"
			readonly counts: readonly [number, number, number, number, number]
	  }
	| { readonly kind: "once" }
	/** Earned once, and shown as a mystery until then. */
	| { readonly kind: "secret" }

export type Achievement = {
	/** Also the name of its picture in `art/achievements`. */
	readonly id: string
	readonly name: string
	readonly description: string
	readonly requirement: string
	readonly earned: Earned
}

export type Category = {
	readonly id: string
	readonly name: string
	/** Its name where there is little room. */
	readonly short: string
	/** The colours of its badges: the field, its shaded side and its lit edge. */
	readonly paint: { readonly base: string; readonly low: string; readonly light: string }
	readonly achievements: ReadonlyArray<Achievement>
}

/** Every achievement. `docs/achievements.md` has the exact rules behind the short requirements. */
export const categories: ReadonlyArray<Category> = [
	{
		id: "winning",
		name: "Winning and playing",
		short: "Winning",
		paint: { base: "#2f8fcb", low: "#1f6fa5", light: "#5cb1e4" },
		achievements: [
			{
				id: "settled-in",
				name: "Settled In",
				description: "This place feels like home.",
				requirement: "Win games",
				earned: { kind: "tiers", counts: [1, 10, 50, 150, 500] },
			},
			{
				id: "photo-finish",
				name: "Photo Finish",
				description: "Too close for comfort.",
				requirement: "Win while an opponent is 1 point short of winning",
				earned: { kind: "once" },
			},
			{
				id: "landslide",
				name: "Landslide",
				description: "Was anyone else playing?",
				requirement: "Win with every opponent at 5 points or less",
				earned: { kind: "once" },
			},
			{
				id: "dark-horse",
				name: "Dark Horse",
				description: "Nobody was watching you.",
				requirement:
					"Win after being alone in last place while an opponent was within 3 points of winning",
				earned: { kind: "once" },
			},
			{
				id: "hat-trick",
				name: "Hat Trick",
				description: "Once is luck. Three times is a problem.",
				requirement: "Win 3 games in a row",
				earned: { kind: "once" },
			},
			{
				id: "ace-up-the-sleeve",
				name: "Ace Up the Sleeve",
				description: "They never saw it coming.",
				requirement: "Win games while holding a hidden victory point card",
				earned: { kind: "tiers", counts: [1, 5, 15, 50, 100] },
			},
			{
				id: "no-medals-needed",
				name: "No Medals Needed",
				description: "Awards are for other people.",
				requirement: "Win without holding Longest Road or Largest Army at the end",
				earned: { kind: "once" },
			},
			{
				id: "village-life",
				name: "Village Life",
				description: "Cities are overrated.",
				requirement: "Win without ever building a city",
				earned: { kind: "once" },
			},
			{
				id: "stolen-crown",
				name: "Stolen Crown",
				description: "That looks better on me.",
				requirement: "Win on the turn you take Longest Road or Largest Army from an opponent",
				earned: { kind: "once" },
			},
			{
				id: "true-colors",
				name: "True Colors",
				description: "Any seat will do.",
				requirement: "Win a game as each color: red, blue, orange and white",
				earned: { kind: "once" },
			},
			{
				id: "part-of-the-furniture",
				name: "Part of the Furniture",
				description: "That’s your spot now.",
				requirement: "Finish games",
				earned: { kind: "tiers", counts: [5, 25, 100, 500, 1000] },
			},
		],
	},
	{
		id: "building",
		name: "Building",
		short: "Building",
		paint: { base: "#4f9a5c", low: "#2f6f42", light: "#7cc07f" },
		achievements: [
			{
				id: "metropolis",
				name: "Metropolis",
				description: "The skyline is all yours.",
				requirement: "Have all 4 cities on the board at once",
				earned: { kind: "once" },
			},
			{
				id: "full-village",
				name: "Full Village",
				description: "No vacancies.",
				requirement: "Have all 5 settlements on the board at once",
				earned: { kind: "once" },
			},
			{
				id: "out-of-asphalt",
				name: "Out of Asphalt",
				description: "The road crew has gone home.",
				requirement: "Build all 15 roads in one game",
				earned: { kind: "once" },
			},
			{
				id: "scenic-route",
				name: "The Scenic Route",
				description: "It’s about the journey.",
				requirement: "Build one unbroken road of length 10 or more",
				earned: { kind: "once" },
			},
			{
				id: "road-closed",
				name: "Road Closed",
				description: "Sorry, private property.",
				requirement: "Cut an opponent’s road with a settlement so they lose Longest Road",
				earned: { kind: "once" },
			},
			{
				id: "going-in-circles",
				name: "Going in Circles",
				description: "Didn’t we pass that sheep already?",
				requirement: "Surround a hex with 6 of your roads",
				earned: { kind: "once" },
			},
			{
				id: "coast-to-coast",
				name: "Coast to Coast",
				description: "From sea to nearby sea.",
				requirement: "Connect 2 harbors with your roads",
				earned: { kind: "once" },
			},
			{
				id: "harbor-master",
				name: "Harbor Master",
				description: "Every ship knows your name.",
				requirement: "Have buildings on 3 different harbors in one game",
				earned: { kind: "once" },
			},
			{
				id: "desert-bloom",
				name: "Desert Bloom",
				description: "Great views, poor soil.",
				requirement: "Build a city beside the desert",
				earned: { kind: "once" },
			},
			{
				id: "company-town",
				name: "Company Town",
				description: "You own the whole block.",
				requirement: "Have buildings on 3 corners of the same hex",
				earned: { kind: "once" },
			},
			{
				id: "busy-day",
				name: "Busy Day",
				description: "Lunch can wait.",
				requirement: "Build a road, a settlement and a city in one turn",
				earned: { kind: "once" },
			},
			{
				id: "double-decker",
				name: "Double Decker",
				description: "One upgrade is never enough.",
				requirement: "Build 2 cities in one turn",
				earned: { kind: "once" },
			},
			{
				id: "early-riser",
				name: "Early Riser",
				description: "First to the skyline.",
				requirement: "Build the first city of the game",
				earned: { kind: "once" },
			},
			{
				id: "balanced-diet",
				name: "Balanced Diet",
				description: "A bit of everything.",
				requirement: "Place your 2 starting settlements beside all 5 resources",
				earned: { kind: "once" },
			},
			{
				id: "playing-the-numbers",
				name: "Playing the Numbers",
				description: "Almost anything will do.",
				requirement: "Have buildings beside 8 different hex numbers at once",
				earned: { kind: "once" },
			},
			{
				id: "road-works",
				name: "Road Works",
				description: "Expect delays.",
				requirement: "Build roads across all your games",
				earned: { kind: "tiers", counts: [25, 150, 750, 2500, 10_000] },
			},
			{
				id: "urban-planner",
				name: "Urban Planner",
				description: "It looked smaller on paper.",
				requirement: "Build cities across all your games",
				earned: { kind: "tiers", counts: [10, 50, 250, 1000, 2500] },
			},
		],
	},
	{
		id: "dice",
		name: "Dice and resources",
		short: "Resources",
		paint: { base: "#ef9f3a", low: "#c26f17", light: "#ffc873" },
		achievements: [
			{
				id: "jackpot",
				name: "Jackpot",
				description: "Bring a bigger cart.",
				requirement: "Collect 8 or more cards from one roll",
				earned: { kind: "once" },
			},
			{
				id: "long-shot",
				name: "Long Shot",
				description: "Told you it was a good spot.",
				requirement: "Collect resources when a 2 or 12 is rolled",
				earned: { kind: "once" },
			},
			{
				id: "hot-streak",
				name: "Hot Streak",
				description: "Don’t change your seat.",
				requirement: "Collect resources from 5 rolls in a row, no matter who rolls",
				earned: { kind: "once" },
			},
			{
				id: "dry-spell",
				name: "Dry Spell",
				description: "Any day now.",
				requirement: "Collect nothing from 8 rolls in a row, no matter who rolls",
				earned: { kind: "secret" },
			},
			{
				id: "seventh-heaven",
				name: "Seventh Heaven",
				description: "Trouble follows you around.",
				requirement: "Roll three 7s in one game",
				earned: { kind: "once" },
			},
			{
				id: "full-pantry",
				name: "Full Pantry",
				description: "Ready for winter.",
				requirement: "Hold at least 2 of every resource",
				earned: { kind: "once" },
			},
			{
				id: "hoarder",
				name: "Hoarder",
				description: "You might need it someday.",
				requirement: "Hold 10 or more of one resource",
				earned: { kind: "once" },
			},
			{
				id: "empty-shelves",
				name: "Empty Shelves",
				description: "Sorry, we’re all out.",
				requirement: "Take the bank’s last card of a resource",
				earned: { kind: "once" },
			},
			{
				id: "harvest-festival",
				name: "Harvest Festival",
				description: "Everyone gets to eat.",
				requirement: "Collect resource cards from dice rolls across all your games",
				earned: { kind: "tiers", counts: [100, 1000, 5000, 25_000, 100_000] },
			},
		],
	},
	{
		id: "robber",
		name: "Robber",
		short: "Robber",
		paint: { base: "#5e4a69", low: "#3d2d48", light: "#856d92" },
		achievements: [
			{
				id: "living-on-the-edge",
				name: "Living on the Edge",
				description: "Not one card more.",
				requirement: "Hold exactly 7 resource cards when a 7 is rolled",
				earned: { kind: "once" },
			},
			{
				id: "heavy-losses",
				name: "Heavy Losses",
				description: "It was nice while it lasted.",
				requirement: "Discard 7 or more cards when a 7 is rolled",
				earned: { kind: "secret" },
			},
			{
				id: "sticky-fingers",
				name: "Sticky Fingers",
				description: "They were just lying there.",
				requirement: "Steal 5 cards with the robber in one game",
				earned: { kind: "once" },
			},
			{
				id: "hot-goods",
				name: "Hot Goods",
				description: "Don’t ask where it came from.",
				requirement:
					"Steal a card and use it that turn to build something you couldn’t otherwise afford",
				earned: { kind: "once" },
			},
			{
				id: "perfect-timing",
				name: "Perfect Timing",
				description: "Out you go, just in time.",
				requirement:
					"Play a Knight before rolling to move the robber off a hex with your building, then roll its number",
				earned: { kind: "once" },
			},
			{
				id: "stakeout",
				name: "Stakeout",
				description: "Nobody’s working today.",
				requirement:
					"Move the robber to a hex whose number is rolled twice before the robber moves again",
				earned: { kind: "once" },
			},
			{
				id: "popular-target",
				name: "Popular Target",
				description: "Was it something you said?",
				requirement: "Be robbed by every opponent in one game",
				earned: { kind: "secret" },
			},
			{
				id: "nothing-to-see-here",
				name: "Nothing to See Here",
				description: "The robber left disappointed.",
				requirement:
					"Have an opponent move the robber to a hex with your building while you hold no resource cards",
				earned: { kind: "secret" },
			},
			{
				id: "career-criminal",
				name: "Career Criminal",
				description: "They know your face.",
				requirement: "Steal cards with the robber across all your games",
				earned: { kind: "tiers", counts: [10, 50, 250, 1000, 4000] },
			},
		],
	},
	{
		id: "cards",
		name: "Development cards and awards",
		short: "Cards",
		paint: { base: "#7c4fc4", low: "#53309a", light: "#a47fe0" },
		achievements: [
			{
				id: "double-crown",
				name: "Double Crown",
				description: "Leave some for the rest of us.",
				requirement: "Hold Longest Road and Largest Army at once",
				earned: { kind: "once" },
			},
			{
				id: "standing-army",
				name: "Standing Army",
				description: "At ease. All of you.",
				requirement: "Play 6 Knights in one game",
				earned: { kind: "once" },
			},
			{
				id: "highway-robbery",
				name: "Highway Robbery",
				description: "I’ll take all of it, thanks.",
				requirement: "Take resource cards with Monopoly across all your games",
				earned: { kind: "tiers", counts: [5, 25, 100, 500, 1500] },
			},
			{
				id: "give-and-take",
				name: "Give and Take",
				description: "Mostly take.",
				requirement: "Trade a resource to a player, then take it back with Monopoly that turn",
				earned: { kind: "once" },
			},
			{
				id: "just-what-i-needed",
				name: "Just What I Needed",
				description: "Funny how that worked out.",
				requirement: "Spend both Year of Plenty cards on one build or development card that turn",
				earned: { kind: "once" },
			},
			{
				id: "fast-lane",
				name: "Fast Lane",
				description: "Blink and you’ll miss it.",
				requirement: "Gain Longest Road with the roads from Road Building",
				earned: { kind: "once" },
			},
			{
				id: "full-repertoire",
				name: "Full Repertoire",
				description: "A trick for every occasion.",
				requirement: "Play Knight, Road Building, Year of Plenty and Monopoly in one game",
				earned: { kind: "once" },
			},
			{
				id: "one-more-card",
				name: "One More Card",
				description: "The next one will be good.",
				requirement: "Buy development cards across all your games",
				earned: { kind: "tiers", counts: [5, 50, 250, 1000, 3500] },
			},
			{
				id: "bottom-of-the-deck",
				name: "Bottom of the Deck",
				description: "That’s all, folks.",
				requirement: "Buy the last development card in the deck",
				earned: { kind: "once" },
			},
			{
				id: "old-soldier",
				name: "Old Soldier",
				description: "Back in my day, we rode uphill.",
				requirement: "Play Knights across all your games",
				earned: { kind: "tiers", counts: [5, 25, 150, 500, 1800] },
			},
		],
	},
	{
		id: "trading",
		name: "Trading",
		short: "Trading",
		paint: { base: "#d9553f", low: "#a2301f", light: "#f08a72" },
		achievements: [
			{
				id: "talk-of-the-market",
				name: "Talk of the Market",
				description: "Everyone’s favorite merchant.",
				requirement: "Trade with every opponent in one game",
				earned: { kind: "once" },
			},
			{
				id: "silver-tongue",
				name: "Silver Tongue",
				description: "They even said thank you.",
				requirement: "Trade exactly 1 card for 3 or more with another player",
				earned: { kind: "once" },
			},
			{
				id: "haggler",
				name: "Haggler",
				description: "Let’s meet in the middle.",
				requirement: "Counter a trade offer and have it accepted",
				earned: { kind: "once" },
			},
			{
				id: "self-made",
				name: "Self-Made",
				description: "No favors asked.",
				requirement: "Win without trading with players; bank and harbor trades are allowed",
				earned: { kind: "once" },
			},
			{
				id: "open-for-business",
				name: "Open for Business",
				description: "Come in, we’re dealing.",
				requirement: "Give or receive cards in player, bank or harbor trades across all your games",
				earned: { kind: "tiers", counts: [50, 500, 2500, 10_000, 30_000] },
			},
			{
				id: "import-export",
				name: "Import/Export",
				description: "Mostly sheep, if anyone asks.",
				requirement: "Give or receive cards in harbor trades across all your games",
				earned: { kind: "tiers", counts: [10, 50, 250, 1000, 4000] },
			},
		],
	},
]
