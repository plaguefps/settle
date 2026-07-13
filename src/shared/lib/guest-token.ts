import type { PlayerIdentity } from "@/shared/types/player-identity"
import { identityFromGuest } from "@/shared/types/player-identity"

const GUEST_ID_PREFIX = "guest-"
const TOKEN_VERSION = "v1"

function bytesToBase64Url(bytes: Uint8Array): string {
	let binary = ""
	for (const byte of bytes) {
		binary += String.fromCharCode(byte)
	}
	return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")
}

function base64UrlToBytes(value: string): Uint8Array | null {
	const padded = value.replaceAll("-", "+").replaceAll("_", "/")
	const padLength = (4 - (padded.length % 4)) % 4
	try {
		const binary = atob(padded + "=".repeat(padLength))
		const bytes = new Uint8Array(binary.length)
		for (let i = 0; i < binary.length; i++) {
			bytes[i] = binary.charCodeAt(i)
		}
		return bytes
	} catch {
		return null
	}
}

function encodePayload(userId: string, displayName: string): string {
	return bytesToBase64Url(new TextEncoder().encode(`${userId}\n${displayName}`))
}

function decodePayload(encoded: string): { userId: string; displayName: string } | null {
	const bytes = base64UrlToBytes(encoded)
	if (!bytes) return null
	const [userId = "", displayName = ""] = new TextDecoder().decode(bytes).split("\n")
	if (!userId) return null
	return { userId, displayName }
}

async function hmacKey(secret: string): Promise<CryptoKey> {
	return crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign", "verify"],
	)
}

async function signPayload(payload: string, secret: string): Promise<string> {
	const key = await hmacKey(secret)
	const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload))
	return bytesToBase64Url(new Uint8Array(signature))
}

async function verifyPayload(payload: string, signature: string, secret: string): Promise<boolean> {
	const signatureBytes = base64UrlToBytes(signature)
	if (!signatureBytes) return false
	const key = await hmacKey(secret)
	const signatureBuffer = signatureBytes.buffer.slice(
		signatureBytes.byteOffset,
		signatureBytes.byteOffset + signatureBytes.byteLength,
	) as ArrayBuffer
	return crypto.subtle.verify("HMAC", key, signatureBuffer, new TextEncoder().encode(payload))
}

/** Creates a new guest player identity with a stable guest-prefixed user id. */
export function mintGuestIdentity(): PlayerIdentity {
	const userId = `${GUEST_ID_PREFIX}${crypto.randomUUID()}`
	const identity = identityFromGuest(userId, `Guest${userId.slice(-4)}`)
	if (!identity) {
		throw new Error("Failed to mint guest identity")
	}
	return identity
}

/** Signs a guest identity into a tamper-evident cookie token. */
export async function signGuestToken(identity: PlayerIdentity, secret: string): Promise<string> {
	if (!identity.userId.startsWith(GUEST_ID_PREFIX)) {
		throw new Error("Guest token user id must use the guest- prefix")
	}
	const payload = encodePayload(identity.userId, identity.displayName)
	const signature = await signPayload(payload, secret)
	return `${TOKEN_VERSION}.${payload}.${signature}`
}

/** Verifies a signed guest token and returns the identity, or null when invalid. */
export async function verifyGuestToken(
	token: string | undefined,
	secret: string,
): Promise<PlayerIdentity | null> {
	if (!token || !secret) return null
	const [version, payload, signature] = token.split(".")
	if (version !== TOKEN_VERSION || !payload || !signature) return null
	if (!(await verifyPayload(payload, signature, secret))) return null

	const decoded = decodePayload(payload)
	if (!decoded) return null
	if (!decoded.userId.startsWith(GUEST_ID_PREFIX)) return null
	return identityFromGuest(decoded.userId, decoded.displayName)
}
