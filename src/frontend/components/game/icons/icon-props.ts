/** Icon props. */
export type IconProps = {
	className?: string
	size?: number
}

/** Icon size. */
export function iconSize(size?: number) {
	return size ?? 24
}
