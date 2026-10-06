# Log in

Log in shows Discord, Google, and the guest return path. A guest who comes back from `/login` can still create a room.

## Sub-features

- `login-discord` shows `Continue with Discord`.
- `login-google` shows `Continue with Google`.
- `login-guest` returns to the lobby with `Continue as Guest`.
- `login-then-room` creates a room after that return.

## How to get to it (user POV)

- Open `/login` from the address bar, or choose `Log in` in the lobby header.
- Choose `Continue with Discord`, `Continue with Google`, or `Continue as Guest`.

## Driving it with control-ui

Preconditions:

- Settle is healthy at `http://localhost:3000`.
- This context has no authenticated session. A guest cookie is fine.

- **Open login.** Go to `/login`. Run `page.goto(new URL("/login", BASE_URL).href)`. The heading reads `Log in`.
- **See the providers.** Read the two actions and the guest link. Run `page.getByRole("button", { name: "Continue with Discord" })`, `page.getByRole("button", { name: "Continue with Google" })`, and `page.getByRole("link", { name: "Continue as Guest" })`. All three are visible.
- **Return as guest.** Choose `Continue as Guest`. Run `page.getByRole("link", { name: "Continue as Guest" }).click()`. The lobby heading reads `Find a game`.
- **Create a room.** Choose `Create Room` once it is enabled. Run `page.getByRole("button", { name: "Create Room" }).click()`. The heading `Get ready to play` is visible.
- **Proof.** Screenshot `/login` while the three entry points are visible, then screenshot the room lobby.

## Gotchas

- Do not complete the Discord or Google redirect in this recipe. Those providers need real credentials. Visibility of the buttons is the proof for those two entry points.
- `Continue as Guest` is a link back to `/`, not a button.
- `Create Room` can still be disabled for a moment after the lobby loads. Wait until it is enabled.
