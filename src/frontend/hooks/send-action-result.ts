import type { PlayActionError } from "@/shared/rpc/errors"

export type SendActionResult =
	| { readonly ok: true }
	| { readonly ok: false; readonly error: PlayActionError }
