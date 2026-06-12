/** Shared robber silhouette used by {@link RobberIcon} and the Knight dev card. */
export function RobberFigure() {
	return (
		<>
			<ellipse cx="20" cy="44" rx="12" ry="3" fill="rgba(0,0,0,0.3)" />
			<path d="M12 42 L12 22 Q20 14 28 22 L28 42 Z" fill="#2a2a2a" stroke="#111" strokeWidth="1" />
			<circle cx="20" cy="16" r="9" fill="#333" stroke="#111" strokeWidth="1" />
			<path d="M8 24 L4 28 L8 30 Z" fill="#2a2a2a" />
			<path d="M32 24 L36 28 L32 30 Z" fill="#2a2a2a" />
			<ellipse cx="17" cy="14" rx="2" ry="1" fill="#555" opacity="0.5" />
		</>
	)
}
