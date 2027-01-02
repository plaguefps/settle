import type { Resource } from "@settle/game-model"
import brick from "./brick.svg"
import grain from "./grain.svg"
import lumber from "./lumber.svg"
import ore from "./ore.svg"
import wool from "./wool.svg"

/** Each resource as a picture on a clear ground. */
export const resourcePictures = {
	lumber,
	brick,
	wool,
	grain,
	ore,
} as const satisfies Record<Resource, string>
