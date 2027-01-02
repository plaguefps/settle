import { createCn, validators } from "cn/config"

/**
 * Joins classes, the last of two that conflict winning. It knows the theme's
 * own font sizes, such as `text-13`: the stock `cn` takes them for colors and
 * drops one that stands beside a color.
 */
export const cn = createCn({
	extend: { theme: { text: [validators.isNumber, "lead", "title", "display"] } },
})
