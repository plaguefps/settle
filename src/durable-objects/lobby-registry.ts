import type { PublicRoom } from "@/game/protocol/messages";
import type { RoomSettings } from "@/game/protocol/messages";
import { Result } from "better-result";
import { DurableObject } from "cloudflare:workers";
import { appErrorResponse } from "@/errors/serialize";
import {
  registerRoomBodySchema,
  unregisterRoomBodySchema,
} from "@/game/protocol/messages";
import { parseRequestBody } from "@/lib/parse-request-body";

type Env = {
  LOBBY_REGISTRY: DurableObjectNamespace;
};

type RegistryEntry = {
  roomId: string;
  name: string;
  hostName: string;
  playerCount: number;
  maxPlayers: number;
  settings: RoomSettings;
  updatedAt: number;
};

export class LobbyRegistryDO extends DurableObject<Env> {
  private rooms = new Map<string, RegistryEntry>();

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/register" && request.method === "POST") {
      const bodyResult = await parseRequestBody(
        request,
        registerRoomBodySchema,
        "Invalid register body",
      );
      if (Result.isError(bodyResult)) return appErrorResponse(bodyResult.error);
      this.rooms.set(bodyResult.value.roomId, {
        ...bodyResult.value,
        updatedAt: Date.now(),
      });
      await this.ctx.storage.put("rooms", Object.fromEntries(this.rooms));
      return Response.json({ ok: true });
    }

    if (url.pathname === "/unregister" && request.method === "POST") {
      const bodyResult = await parseRequestBody(
        request,
        unregisterRoomBodySchema,
        "Invalid unregister body",
      );
      if (Result.isError(bodyResult)) return appErrorResponse(bodyResult.error);
      this.rooms.delete(bodyResult.value.roomId);
      await this.ctx.storage.put("rooms", Object.fromEntries(this.rooms));
      return Response.json({ ok: true });
    }

    if (url.pathname === "/list") {
      const list: PublicRoom[] = [...this.rooms.values()]
        .filter((r) => r.playerCount < r.maxPlayers)
        .map((r) => ({
          roomId: r.roomId,
          name: r.name,
          hostName: r.hostName,
          playerCount: r.playerCount,
          maxPlayers: r.maxPlayers,
          settings: r.settings,
        }));
      return Response.json(list);
    }

    return new Response("Not found", { status: 404 });
  }

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void this.ctx.blockConcurrencyWhile(async () => {
      const stored =
        await this.ctx.storage.get<Record<string, RegistryEntry>>("rooms");
      if (stored) this.rooms = new Map(Object.entries(stored));
    });
  }
}
