/** Sequential async animation queue. */
export class AnimationQueue {
	private queue: Array<() => Promise<void>> = []
	private running = false
	private idleListeners = new Set<() => void>()

	enqueue(task: () => Promise<void>): void {
		this.queue.push(task)
		void this.drain()
	}

	/** Drop pending tasks (e.g. on reconnect fast-forward). */
	clear(): void {
		this.queue = []
	}

	onIdle(listener: () => void): () => void {
		this.idleListeners.add(listener)
		return () => this.idleListeners.delete(listener)
	}

	get isRunning(): boolean {
		return this.running
	}

	get pendingCount(): number {
		return this.queue.length
	}

	private notifyIdle(): void {
		for (const listener of this.idleListeners) listener()
	}

	private async drain(): Promise<void> {
		if (this.running) return
		this.running = true
		try {
			while (this.queue.length > 0) {
				const task = this.queue.shift()
				if (task) await task()
			}
		} finally {
			this.running = false
			this.notifyIdle()
		}
	}
}
