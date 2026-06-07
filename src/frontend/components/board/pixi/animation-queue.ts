import type { GameAnimationEvent } from "@/frontend/components/board/pixi/types"

export type AnimationPlayer = (event: GameAnimationEvent) => Promise<void>

type QueueItem = {
	id: string
	event: GameAnimationEvent
}

/** Serial animation queue: events play in order without blocking state updates. */
export class AnimationQueue {
	private items: QueueItem[] = []
	private running = false
	private generation = 0
	private nextId = 0

	constructor(private readonly play: AnimationPlayer) {}

	/** Number of pending animations (excluding the one currently playing). */
	get pendingCount(): number {
		return this.items.length
	}

	/** Whether an animation is actively playing. */
	get isPlaying(): boolean {
		return this.running
	}

	enqueue(event: GameAnimationEvent): string {
		const id = `anim-${this.nextId++}`
		this.items.push({ id, event })
		void this.pump()
		return id
	}

	enqueueMany(events: GameAnimationEvent[]): string[] {
		return events.map(event => this.enqueue(event))
	}

	/** Drops pending items; the current animation still finishes unless cancelAll is used. */
	clearPending(): void {
		this.items = []
	}

	/** Stops everything immediately and invalidates in-flight animations. */
	cancelAll(): void {
		this.generation++
		this.items = []
		this.running = false
	}

	private async pump(): Promise<void> {
		if (this.running) return
		this.running = true
		const gen = this.generation

		while (this.items.length > 0 && gen === this.generation) {
			const item = this.items.shift()!
			try {
				await this.play(item.event)
			} catch {
				// Animation failures must not block the queue.
			}
		}

		if (gen === this.generation) this.running = false
	}
}
