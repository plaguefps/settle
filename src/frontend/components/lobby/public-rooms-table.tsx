import { DoorOpen, Loader2, Plus, Users } from "lucide-react"
import { useState } from "react"
import { Badge } from "@/frontend/components/ui/badge"
import { Button } from "@/frontend/components/ui/button"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/frontend/components/ui/dialog"
import { Input } from "@/frontend/components/ui/input"
import { Label } from "@/frontend/components/ui/label"
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/frontend/components/ui/table"
import { cn } from "@/shared/lib/utils"

export type PublicRoomRow = {
	roomId: string
	name: string
	hostName: string
	playerCount: number
	maxPlayers: number
}

type PublicRoomsTableProps = {
	rooms: PublicRoomRow[]
	connected: boolean
	canInteract: boolean
	creating: boolean
	onCreate: () => void
	onJoin: (roomId: string) => void
}

/** Public rooms list with create/join actions beneath the table. */
export function PublicRoomsTable({
	rooms,
	connected,
	canInteract,
	creating,
	onCreate,
	onJoin,
}: PublicRoomsTableProps) {
	const [joinOpen, setJoinOpen] = useState(false)
	const [joinRoomId, setJoinRoomId] = useState("")

	function submitJoin() {
		const roomId = joinRoomId.trim()
		if (!roomId || !canInteract) return
		onJoin(roomId)
		setJoinOpen(false)
		setJoinRoomId("")
	}

	return (
		<section className="animate-surface-rise space-y-5">
			<div className="surface-glass overflow-hidden rounded-2xl">
				<div className="flex items-center justify-between gap-3 border-b border-border/70 px-5 py-4">
					<div>
						<h2 className="text-lg font-semibold tracking-tight">Public rooms</h2>
						<p className="text-sm text-muted-foreground">Join an open lobby or start your own.</p>
					</div>
					{!connected && (
						<Badge
							variant="outline"
							className="shrink-0 border-transparent bg-warning/20 font-medium text-warning"
						>
							Reconnecting…
						</Badge>
					)}
				</div>

				{rooms.length === 0 ? (
					<div className="flex flex-col items-center justify-center gap-2 px-5 py-16 text-center">
						<div className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
							<Users className="size-5" />
						</div>
						<p className="font-medium">No public rooms yet</p>
						<p className="max-w-sm text-sm text-muted-foreground">
							Create a room and make it public so others can find you, or join with a room code.
						</p>
					</div>
				) : (
					<Table>
						<TableHeader>
							<TableRow className="hover:bg-transparent">
								<TableHead className="px-5">Room</TableHead>
								<TableHead className="hidden sm:table-cell">Host</TableHead>
								<TableHead className="w-28">Players</TableHead>
								<TableHead className="w-24 px-5 text-right"> </TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{rooms.map(room => {
								const full = room.playerCount >= room.maxPlayers
								return (
									<TableRow key={room.roomId} className="group">
										<TableCell className="px-5 font-medium">{room.name}</TableCell>
										<TableCell className="hidden text-muted-foreground sm:table-cell">
											{room.hostName}
										</TableCell>
										<TableCell>
											<span
												className={cn(
													"tabular-nums",
													full ? "text-muted-foreground" : "text-foreground",
												)}
											>
												{room.playerCount}/{room.maxPlayers}
											</span>
										</TableCell>
										<TableCell className="px-5 text-right">
											<Button
												type="button"
												size="sm"
												variant={full ? "secondary" : "default"}
												disabled={!canInteract || full}
												onClick={() => onJoin(room.roomId)}
											>
												{full ? "Full" : "Join"}
											</Button>
										</TableCell>
									</TableRow>
								)
							})}
						</TableBody>
					</Table>
				)}
			</div>

			<div className="flex flex-col gap-3 sm:flex-row sm:justify-center">
				<Button
					type="button"
					size="lg"
					className="min-w-44 gap-1"
					onClick={onCreate}
					disabled={!canInteract || creating}
				>
					{creating ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
					Create Room
				</Button>
				<Button
					type="button"
					size="lg"
					variant="outline"
					className="min-w-44 gap-1"
					disabled={!canInteract}
					onClick={() => setJoinOpen(true)}
				>
					<DoorOpen className="size-4" />
					Join Room
				</Button>
			</div>

			<Dialog open={joinOpen} onOpenChange={setJoinOpen}>
				<DialogContent className="sm:max-w-md">
					<DialogHeader>
						<DialogTitle>Join a room</DialogTitle>
						<DialogDescription>
							Enter a room code to join a private or public lobby.
						</DialogDescription>
					</DialogHeader>
					<form
						className="space-y-4"
						onSubmit={event => {
							event.preventDefault()
							submitJoin()
						}}
					>
						<div className="space-y-2">
							<Label htmlFor="join-room-id">Room code</Label>
							<Input
								id="join-room-id"
								value={joinRoomId}
								onChange={event => setJoinRoomId(event.target.value)}
								placeholder="Paste room id"
								autoComplete="off"
								autoFocus
							/>
						</div>
						<DialogFooter>
							<Button type="button" variant="ghost" onClick={() => setJoinOpen(false)}>
								Cancel
							</Button>
							<Button type="submit" disabled={!canInteract || joinRoomId.trim().length === 0}>
								Join
							</Button>
						</DialogFooter>
					</form>
				</DialogContent>
			</Dialog>
		</section>
	)
}
