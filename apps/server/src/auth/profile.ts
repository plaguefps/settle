import { AvatarKey } from "@settle/protocol"
import { Array, Option, pipe, Schema, String as Str } from "effect"

/**
 * Where Discord keeps a player's picture, below its image host and without the extension. It names
 * the player's Discord account, so it never leaves the server.
 */
export const Avatar = Schema.String.check(
	Schema.isPattern(/^(?:avatars\/\d+\/(?:a_)?[0-9a-f]+|embed\/avatars\/\d)$/),
)

export type Avatar = typeof Avatar.Type

/** A player as the others at the table see them, set as they sit down: from their account, or drawn for a guest. */
export const Profile = Schema.Struct({
	name: Schema.NonEmptyString,
	avatar: Schema.Option(Avatar),
})

export type Profile = typeof Profile.Type

/** Who asks for a seat: the id of their account, which never leaves the server, and how they show. */
export const Sender = Schema.Struct({
	account: Schema.Option(Schema.String),
	profile: Schema.Option(Profile),
})

export type Sender = typeof Sender.Type

/** A sender nothing is known of, whose seat goes by its colour. */
export const guest: Sender = { account: Option.none(), profile: Option.none() }

/** A sender as text: an RPC to a Durable Object carries only plain data. */
export const SenderText = Sender.pipe(Schema.toCodecJson, Schema.fromJsonString)

const host = "https://cdn.discordapp.com/"

/** The picture at `image`, if it is one of Discord's. Nothing else is ever fetched. */
export const avatarAt = (image: string): Option.Option<Avatar> =>
	Option.liftPredicate(image, Str.startsWith(host)).pipe(
		Option.map(address => Str.replace(/\.\w+$/, "")(Str.slice(host.length)(address))),
		Option.flatMap(Schema.decodeOption(Avatar)),
	)

/** What the players' browsers know a picture by: its hash alone. */
export const avatarKey = (avatar: Avatar): AvatarKey =>
	AvatarKey.make(Array.lastNonEmpty(Str.split("/")(avatar)))

/** Discord's own pictures, for players without one, come as PNG only. */
const isStock = Str.startsWith("embed/")

export const avatarType = (avatar: Avatar) => (isStock(avatar) ? "image/png" : "image/webp")

/** Where to fetch a picture from. An animated one stands still. */
export const avatarUrl = (avatar: Avatar) =>
	isStock(avatar) ? `${host}${avatar}.png` : `${host}${avatar}.webp?size=128`

/** How many characters of a name the table shows. */
const nameLimit = 20

/** `name` without what could garble the words around it, and cut to fit a seat. */
const seatName = (name: string) => {
	const clean = pipe(
		name,
		// Line breaks, and marks that are invisible or turn the text around.
		Str.replaceAll(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " "),
		Str.replaceAll(/\p{Cf}/gu, ""),
		// Accents piled up until they cover the lines above and below.
		Str.replaceAll(/(\p{M}{2})\p{M}+/gu, "$1"),
		Str.replaceAll(/\s+/gu, " "),
		Str.trim,
	)

	const characters = Array.fromIterable(clean)

	return characters.length > nameLimit
		? `${Str.trimEnd(Array.join(Array.take(characters, nameLimit - 1), ""))}…`
		: clean
}

type Known = { readonly name: string; readonly avatar: Option.Option<Avatar> }

/** How `account` shows at the table. None if there is nothing to read in the name. */
export const profileOf = ({ name, avatar }: Known): Option.Option<Profile> =>
	Option.map(Option.liftPredicate(seatName(name), Str.isNonEmpty), name => ({ name, avatar }))
