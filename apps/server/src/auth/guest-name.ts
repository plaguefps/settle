import { Array, Effect, String as Str } from "effect"
import { uniformBelow } from "../secrets"

/** Short, so that a name and its number fit a seat. */
const names = Str.split(
	"Ada Alba Alex Amir Anya Arlo Asha Axel Bea Ben Bob Bruno Cam Carl Chloe Clara Cleo Cole Dana Dara Dev Diego Dina Drew Eden Eli Ella Elsa Emil Emma Enzo Erin Esme Eva Ezra Faye Felix Finn Flora Fred Gabe Gail Gia Gus Hana Hank Hazel Hugo Ida Igor Ines Iris Isla Ivan Ivy Jack Jade Jay Jill Joel Jonas June Kai Kara Kira Kofi Kurt Lara Lena Leo Lila Lola Lou Luca Lucy Luna Mae Marco Maya Mia Milo Mina Moe Nadia Nate Nia Nico Nina Noah Nora Olga Omar Opal Oscar Otis Otto Pablo Pam Paz Penny Petra Quinn Rae Ravi Remy Rex Rita Rosa Ruby Rumi Sage Sam Sara Seth Sid Sky Sofia Stan Suki Tara Tariq Ted Tess Theo Tina Toby Uma Vera Viktor Wade Wanda Will Wren Yara Yuki Zane Zara Zoe",
	" ",
)

/** A name for a player without an account, such as `Bob#1234`. */
export const randomGuestName = Effect.gen(function* () {
	const index = yield* uniformBelow(names.length)
	const name = yield* Effect.fromOption(Array.get(names, index)).pipe(Effect.orDie)
	const number = yield* uniformBelow(10_000)

	return `${name}#${Str.padStart(4, "0")(String(number))}`
})
