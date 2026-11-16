# Topology and gallery

> Hot-seat at `/` goes away in the next PR (M7-2). Use the online section below for new runs.

The board exposes shared topology and a public terrain and building gallery.

## Sub-features

- `topology-toggle` overlays 54 shared vertices and 72 shared edges.
- `gallery-art` shows six terrain types, buildings in four player colors, and the robber.

## How to get to it (user POV)

- Toggle `Show topology` below the board by pointer or keyboard.
- Scroll to `Terrain and piece gallery` below the initial placement section.

## Driving it with `preview_*`

Preconditions:

- Doctor passed and the board is rendered. Capture the initial canvas.

- Snapshot and click the `Show topology` checkbox ref using `preview_act`. Require checked state, visible vertex/edge overlay, and `54 shared vertices · 72 shared edges`. Screenshot the board. Toggle off and require unchecked state and `Robber on hex <HexId>.` Require `<HexId>` to match the robber's current hex, including after movement.
- Tab to the same checkbox and press Space. Require the same checked overlay. Press Space again to restore it. Record both input paths.
- Scroll with `preview_act` to the gallery. Snapshot its accessible image names and capture screenshots of all terrain tiles, roads, settlements, cities in red/blue/orange/white, and `Robber piece`. Require visible artwork without broken images. Inspect enough screenshots to cover content outside the viewport.
- Confirm the board still has terrain, number tokens, ports, sea frame and desert robber after toggling. An accessible gallery label without rendered artwork is insufficient.

## Gotchas

- Topology labels and legal placement markers are separate overlays. Toggling topology must not place a piece or change setup status.
- `verify.mjs` uses adapter fixtures for renderer proof. Its pass is not evidence that this public toggle or gallery works.

## Online

The topology toggle sits under the board in every room tab and is local to that tab. `verify-online.mjs` (journey `setup`) toggles it in a three-seat room and requires `54 shared vertices · 72 shared edges`. The terrain and piece gallery renders only at `/` today; a room has no gallery.
