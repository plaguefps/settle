import { Record } from "effect"

const files = import.meta.glob<string>("./achievements/*.svg", { eager: true, import: "default" })

/** The picture named `name`: an achievement's id, `secret` or `crest`. */
export const achievementPicture = (name: string) => Record.get(files, `./achievements/${name}.svg`)
