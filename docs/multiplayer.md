# Online multiplayer

Ember Shores can be played with other people in the same Vespera: drive
together, race across the bridges, fly formation in the helicopter and
chat. Open the game, press the **Online** button (bottom-left, above the
radar) or **Enter** in-game, and either:

- **Create room** — you host; share the 4-letter code or the invite link
  (`?room=CODE`) with friends. Anyone who opens the link and presses
  Join lands in your room.
- **Join room** — type the code someone gave you.
- **Quick play** — drop into the public room if someone is hosting it,
  or host it yourself if nobody is.

## Public servers (persistent rooms)

Private rooms above need a friend online to host. For always-on rooms,
run the tiny relay in [`server/`](../server/README.md) (Node + `ws`,
deploys free on Render/Fly/Railway/a VPS/Docker) and connect to it from
the panel's **Public server** field:

- **Host public room** — opens a listed room anyone on that server can
  see and join; it stays listed until it empties.
- **Public rooms list** — browse rooms with player counts and jump in.
- **Quick play** on a server joins the busiest listed room (or opens one).
- Invite links from server rooms carry `&server=wss://…` so friends land
  in the right place automatically.

The server holds rooms/rosters and relays snapshots + chat; it never
simulates gameplay (players stay authoritative, same as peer-to-peer).
The address is remembered per browser, or bake it into the site with
`VITE_NET_SERVER=wss://…` at build time. Leave the field empty and
you're back to pure peer-to-peer private rooms.

## Why peer-to-peer? (the GitHub Pages bit)

GitHub Pages only serves static files: it cannot run a game server,
hold sockets open or keep shared state between visitors. So the
browser build connects players **directly to each other** with WebRTC
(via [PeerJS](https://peerjs.com/)):

1. PeerJS's public broker only introduces players to each other
   (signalling). It never sees your gameplay.
2. Gameplay then flows browser→browser over encrypted WebRTC data
   channels. There is no account, no api key and nothing to deploy
   besides the static site itself.
3. The room creator is the relay ("host"): guests send their position
   to the host, who forwards it to everyone else. Fine for the target
   of up to 12 players; if the host leaves, the room closes and anyone
   can host a fresh one with the same code.

## What syncs — and what doesn't (yet)

Synced, client-authoritative at ~15 snapshots/second with ~120 ms
interpolation on the receiving side:

- On-foot players (walk, sprint, swim), with nameplates.
- Cars (full model, colour, steering wheel, brakes, driver puppet).
  Local AI traffic brakes for remote cars, and you can bump into them;
  they can't be stolen or damaged from your machine.
- Motorcycles, the Aster H4 helicopter (rotors included) and skimmers.
- Text chat (Enter), player list, join/leave notices.

Still simulated locally per machine (unchanged single-player systems):

- AI traffic, pedestrians, police pursuits, jobs and races, weather and
  time of day. Think of it as everyone sharing the city and each other,
  inside their own copy of the traffic simulation.
- Damage, gunfire and falls are **not** synced yet, and remote players
  don't collide with local traffic drivers. Hosts relays are trusted —
  this is a friends-in-a-room feature, not ranked anti-cheat territory.

## Playing it locally for testing

Open the game in two browsers (or a normal + a private window), create
a room in one, join with the code in the other. Both players spawn at
their own save position, so drive to meet each other — the radar only
shows your own car, like the real thing.

Headless automated test: build a development bundle, serve it, open two
pages in one headless Edge (separate tabs), create a room in tab 1 and
join from tab 2 via `?room=<code>`. In dev builds `window.bwNet` exposes
`{ session, remotes, ui }` and `window.bw` the game/view for assertions.

## Deploying to GitHub Pages

`.github/workflows/deploy.yml` builds `dist/` and publishes it with the
official Pages actions. One-time setup: push the repo to GitHub, then
**Settings → Pages → Build and deployment → Source: GitHub Actions**.
Every push to `main` then goes live at
`https://<username>.github.io/<repo>/`. The Vite `base: './'` setting
already makes asset paths work under the repo sub-path.

Note: multiplayer needs internet access for the PeerJS signalling
broker and WebRTC STUN. If the public broker is ever unavailable, the
same client code can point at a self-hosted PeerJS server
(`new Peer(id, { host, port, path })` in `src/net/session.ts`) — that's
a five-line change plus hosting that tiny relay somewhere.

## Files

| File | Role |
| --- | --- |
| `src/net/protocol.ts` | Snapshot format, capture, sanitising, interpolation |
| `src/net/session.ts` | PeerJS rooms: host/guest, roster, chat relay |
| `src/net/server-session.ts` | Public-server transport (WebSocket client) |
| `src/net/multiplayer.ts` | Facade switching between the two transports |
| `server/server.mjs` | Deployable public-room relay (health at `/health`) |
| `src/net/remotes.ts` | Applies snapshots to real cars/walkers in the sim |
| `src/render/remote-view.ts` | Nameplates + remote bike/heli/skimmer meshes |
| `src/ui/multiplayer.ts` (+ `.css`) | Online button, room panel, chat |
