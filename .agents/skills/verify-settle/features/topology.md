# Topology

The board can overlay its shared topology. The toggle sits under the board in every room tab and is local to that tab.

## Sub-features

- `topology-toggle` overlays 54 shared vertices and 72 shared edges.

## How to get to it (user POV)

- Toggle `Show topology` below the board by pointer or keyboard, in any seat's tab once the room has started.

## Driving it with `preview_*`

Preconditions:

- A started room per [the online room map](online-room.md), with the board rendered. Capture the initial canvas.

- Snapshot and click the `Show topology` checkbox ref using `preview_act`. Require checked state, visible vertex/edge overlay, and `54 shared vertices · 72 shared edges`. Screenshot the board. Toggle off and require unchecked state and `Robber on hex <HexId>.` Require `<HexId>` to match the robber's current hex, including after movement.
- Tab to the same checkbox and press Space. Require the same checked overlay. Press Space again to restore it. Record both input paths.
- Require the other seats' tabs to keep their own toggle state.
- Confirm the board still has terrain, number tokens, ports, sea frame and robber after toggling.

## Gotchas

- Topology labels and legal placement markers are separate overlays. Toggling topology must not place a piece or change the status.
- `verify.mjs` uses adapter fixtures for renderer proof. Its pass is not evidence that this public toggle works.
- `verify-online.mjs` (journey `setup`) toggles it in a three-seat room and requires `54 shared vertices · 72 shared edges`.
