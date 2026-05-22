import type { PublicRoom } from "@/game/protocol/messages";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Result } from "better-result";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useUserSocket } from "@/hooks/use-room-socket";
import { authClient } from "@/lib/auth-client";
import { createRoom, joinRoom, listPublicRooms } from "@/lib/room-api";

export const Route = createFileRoute("/")({
  component: LobbyPage,
});

function LobbyPage() {
  const { data: session } = authClient.useSession();
  const navigate = useNavigate();
  const [roomName, setRoomName] = useState("");
  const [rooms, setRooms] = useState<PublicRoom[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { events } = useUserSocket(!!session);

  const refreshRooms = async () => {
    const result = await listPublicRooms();
    const deserialized = Result.deserialize<PublicRoom[], never>(result);
    if (Result.isOk(deserialized)) {
      setRooms(deserialized.value);
    }
  };

  useEffect(() => {
    void refreshRooms();
    const interval = setInterval(refreshRooms, 5000);
    return () => clearInterval(interval);
  }, []);

  const handleCreate = async () => {
    if (!roomName.trim()) {
      setError("Enter a room name");
      return;
    }
    setLoading(true);
    setError(null);
    const result = await createRoom(roomName.trim());
    const deserialized = Result.deserialize<
      { roomId: string },
      { tag: string; message?: string }
    >(result);
    setLoading(false);
    if (Result.isError(deserialized)) {
      const err = deserialized.error as {
        message?: string;
        _tag?: string;
        tag?: string;
      };
      setError(err.message ?? err._tag ?? err.tag ?? "Failed to create room");
      return;
    }
    void navigate({
      to: "/room/$roomId",
      params: { roomId: deserialized.value.roomId },
    });
  };

  const handleJoin = async (roomId: string) => {
    setLoading(true);
    const result = await joinRoom(roomId);
    setLoading(false);
    const deserialized = Result.deserialize<
      { roomId: string },
      { tag: string }
    >(result);
    if (Result.isOk(deserialized)) {
      void navigate({ to: "/room/$roomId", params: { roomId } });
    } else {
      const err = deserialized.error as {
        _tag?: string;
        tag?: string;
        message?: string;
      };
      setError(err.message ?? err._tag ?? err.tag ?? "Failed to join room");
    }
  };

  if (!session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-game-ocean text-primary-foreground">
        <Card className="mx-4 w-full max-w-md">
          <CardHeader>
            <CardTitle className="text-3xl text-primary">Settle</CardTitle>
            <p className="text-sm text-muted-foreground">
              Settlers of Catan — sign in to play
            </p>
          </CardHeader>
          <CardContent>
            <AuthForm />
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background p-8">
      <div className="mx-auto max-w-4xl space-y-8">
        <header className="flex items-center justify-between">
          <h1 className="text-3xl font-bold text-primary">Settle Lobby</h1>
          <div className="flex items-center gap-4">
            <span className="text-muted-foreground">{session.user.name}</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => authClient.signOut()}
            >
              Sign out
            </Button>
          </div>
        </header>

        {events.length > 0 && (
          <Card className="border-amber-500/50 bg-amber-500/10">
            <CardContent className="pt-4">
              {events.slice(-1).map((e, i) => (
                <p key={i} className="text-sm">
                  {e.type === "room_invite"
                    ? `Invited to room: ${(e.payload as { roomName: string }).roomName}`
                    : e.type}
                </p>
              ))}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Create Room</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex gap-3">
              <Input
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                placeholder="Room name"
                className="flex-1"
              />
              <Button type="button" onClick={handleCreate} disabled={loading}>
                Create
              </Button>
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Public Rooms</CardTitle>
            <Button
              type="button"
              variant="link"
              size="sm"
              onClick={refreshRooms}
            >
              Refresh
            </Button>
          </CardHeader>
          <CardContent>
            {rooms.length === 0 ? (
              <p className="text-muted-foreground">No public rooms available</p>
            ) : (
              <ul className="space-y-3">
                {rooms.map((room) => (
                  <li
                    key={room.roomId}
                    className="flex items-center justify-between rounded-lg border p-4"
                  >
                    <div>
                      <p className="font-medium">{room.name}</p>
                      <p className="text-sm text-muted-foreground">
                        Host: {room.hostName} · {room.playerCount}/
                        {room.maxPlayers} players
                      </p>
                    </div>
                    <Button
                      type="button"
                      onClick={() => handleJoin(room.roomId)}
                      disabled={loading || room.playerCount >= room.maxPlayers}
                    >
                      Join
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function AuthForm() {
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.SubmitEvent) => {
    e.preventDefault();
    setError(null);
    if (isSignUp) {
      const res = await authClient.signUp.email({ email, password, name });
      if (res.error) setError(res.error.message ?? "Sign up failed");
    } else {
      const res = await authClient.signIn.email({ email, password });
      if (res.error) setError(res.error.message ?? "Sign in failed");
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {isSignUp && (
        <div className="space-y-2">
          <Label htmlFor="name">Name</Label>
          <Input
            id="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </div>
      )}
      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <Button type="submit" className="w-full">
        {isSignUp ? "Sign Up" : "Sign In"}
      </Button>
      <Button
        type="button"
        variant="ghost"
        className="w-full"
        onClick={() => setIsSignUp(!isSignUp)}
      >
        {isSignUp
          ? "Already have an account? Sign in"
          : "Need an account? Sign up"}
      </Button>
    </form>
  );
}
