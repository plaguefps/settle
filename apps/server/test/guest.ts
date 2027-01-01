import type { Sender } from "../src/auth/profile"
import { Option } from "effect"

/** A player without an account. The room gives each further one a number of their own. */
export const guest: Sender = {
	account: Option.none(),
	profile: { name: "Guest#0001", avatar: Option.none() },
}
