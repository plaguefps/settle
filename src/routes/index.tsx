import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { Result } from "better-result"
import { useEffect, useState } from "react"
import { authClient } from "@/lib/auth-client"
import { createRoom, joinRoom, listPublicRooms } from "@/lib/room-api"
import { useUserSocket } from "@/hooks/useRoomSocket"
import type { PublicRoom } from "@/game/protocol/messages"

export const Route = createFileRoute("/")({
	component: LobbyPage,
})

function LobbyPage() {
	const { data: session } = authClient.useSession()
	const navigate = useNavigate()
	const [roomName, setRoomName] = useState("")
	const [rooms, setRooms] = useState<PublicRoom[]>([])
	const [loading, setLoading] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const { events } = useUserSocket(!!session)

	const refreshRooms = async () => {
		const result = await listPublicRooms()
		const deserialized = Result.deserialize<PublicRoom[], never>(result)
		if (Result.isOk(deserialized)) {
			setRooms(deserialized.value)
		}
	}

	useEffect(() => {
		refreshRooms()
		const interval = setInterval(refreshRooms, 5000)
		return () => clearInterval(interval)
	}, [])

	const handleCreate = async () => {
		if (!roomName.trim()) {
			setError("Enter a room name")
			return
		}
		setLoading(true)
		setError(null)
		const result = await createRoom(roomName.trim())
		const deserialized = Result.deserialize<{ roomId: string }, { tag: string; message?: string }>(result)
		setLoading(false)
		if (Result.isError(deserialized)) {
			const err = deserialized.error as { message?: string; _tag?: string; tag?: string }
			setError(err.message ?? err._tag ?? err.tag ?? "Failed to create room")
			return
		}
		// Host is already in the room after create; join only needed for other players.
		navigate({ to: "/room/$roomId", params: { roomId: deserialized.value.roomId } })
	}

	const handleJoin = async (roomId: string) => {
		setLoading(true)
		const result = await joinRoom(roomId)
		setLoading(false)
		const deserialized = Result.deserialize<{ roomId: string }, { tag: string }>(result)
		if (Result.isOk(deserialized)) {
			navigate({ to: "/room/$roomId", params: { roomId } })
		} else {
			const err = deserialized.error as { _tag?: string; tag?: string; message?: string }
			setError(err.message ?? err._tag ?? err.tag ?? "Failed to join room")
		}
	}

	if (!session) {
		return (
			<div className="min-h-screen bg-slate-900 text-white flex items-center justify-center">
				<div className="max-w-md w-full p-8 space-y-6">
					<h1 className="text-4xl font-bold text-amber-400">Settle</h1>
					<p className="text-slate-300">Settlers of Catan — sign in to play</p>
					<AuthForm />
				</div>
			</div>
		)
	}

	return (
		<div className="min-h-screen bg-slate-900 text-white p-8">
			<div className="max-w-4xl mx-auto space-y-8">
				<header className="flex items-center justify-between">
					<h1 className="text-3xl font-bold text-amber-400">Settle Lobby</h1>
					<div className="flex items-center gap-4">
						<span className="text-slate-300">{session.user.name}</span>
						<button
							type="button"
							onClick={() => authClient.signOut()}
							className="text-sm text-slate-400 hover:text-white"
						>
							Sign out
						</button>
					</div>
				</header>

				{events.length > 0 && (
					<div className="bg-amber-900/30 border border-amber-600 rounded p-3">
						{events.slice(-1).map((e, i) => (
							<p key={i}>
								{e.type === "room_invite"
									? `Invited to room: ${(e.payload as { roomName: string }).roomName}`
									: e.type}
							</p>
						))}
					</div>
				)}

				<section className="bg-slate-800 rounded-lg p-6 space-y-4">
					<h2 className="text-xl font-semibold">Create Room</h2>
					<div className="flex gap-3">
						<input
							type="text"
							value={roomName}
							onChange={(e) => setRoomName(e.target.value)}
							placeholder="Room name"
							className="flex-1 px-4 py-2 rounded bg-slate-700 border border-slate-600"
						/>
						<button
							type="button"
							onClick={handleCreate}
							disabled={loading}
							className="px-6 py-2 bg-amber-500 text-slate-900 font-semibold rounded hover:bg-amber-400 disabled:opacity-50"
						>
							Create
						</button>
					</div>
					{error && <p className="text-red-400 text-sm">{error}</p>}
				</section>

				<section className="bg-slate-800 rounded-lg p-6 space-y-4">
					<div className="flex items-center justify-between">
						<h2 className="text-xl font-semibold">Public Rooms</h2>
						<button type="button" onClick={refreshRooms} className="text-sm text-amber-400 hover:underline">
							Refresh
						</button>
					</div>
					{rooms.length === 0 ? (
						<p className="text-slate-400">No public rooms available</p>
					) : (
						<ul className="space-y-3">
							{rooms.map((room) => (
								<li
									key={room.roomId}
									className="flex items-center justify-between bg-slate-700 rounded p-4"
								>
									<div>
										<p className="font-medium">{room.name}</p>
										<p className="text-sm text-slate-400">
											Host: {room.hostName} · {room.playerCount}/{room.maxPlayers} players
										</p>
									</div>
									<button
										type="button"
										onClick={() => handleJoin(room.roomId)}
										disabled={loading || room.playerCount >= room.maxPlayers}
										className="px-4 py-2 bg-green-600 rounded hover:bg-green-500 disabled:opacity-50"
									>
										Join
									</button>
								</li>
							))}
						</ul>
					)}
				</section>
			</div>
		</div>
	)
}

function AuthForm() {
	const [isSignUp, setIsSignUp] = useState(false)
	const [email, setEmail] = useState("")
	const [password, setPassword] = useState("")
	const [name, setName] = useState("")
	const [error, setError] = useState<string | null>(null)

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault()
		setError(null)
		if (isSignUp) {
			const res = await authClient.signUp.email({ email, password, name })
			if (res.error) setError(res.error.message ?? "Sign up failed")
		} else {
			const res = await authClient.signIn.email({ email, password })
			if (res.error) setError(res.error.message ?? "Sign in failed")
		}
	}

	return (
		<form onSubmit={handleSubmit} className="space-y-4">
			{isSignUp && (
				<input
					type="text"
					value={name}
					onChange={(e) => setName(e.target.value)}
					placeholder="Name"
					required
					className="w-full px-4 py-2 rounded bg-slate-800 border border-slate-600"
				/>
			)}
			<input
				type="email"
				value={email}
				onChange={(e) => setEmail(e.target.value)}
				placeholder="Email"
				required
				className="w-full px-4 py-2 rounded bg-slate-800 border border-slate-600"
			/>
			<input
				type="password"
				value={password}
				onChange={(e) => setPassword(e.target.value)}
				placeholder="Password"
				required
				className="w-full px-4 py-2 rounded bg-slate-800 border border-slate-600"
			/>
			{error && <p className="text-red-400 text-sm">{error}</p>}
			<button type="submit" className="w-full py-2 bg-amber-500 text-slate-900 font-semibold rounded">
				{isSignUp ? "Sign Up" : "Sign In"}
			</button>
			<button type="button" onClick={() => setIsSignUp(!isSignUp)} className="w-full text-sm text-slate-400">
				{isSignUp ? "Already have an account? Sign in" : "Need an account? Sign up"}
			</button>
		</form>
	)
}
