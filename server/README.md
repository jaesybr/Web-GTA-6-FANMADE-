# Ember Shores — public server

A tiny persistent relay (Node + `ws`, ~350 lines) that holds multiplayer
rooms open 24/7 so friends can drop in any time — no host-friend required.

It does **not** simulate gameplay. It lists public rooms, tracks rosters,
and relays each player's position snapshots + chat to the others in the
room (same client-authoritative model as the peer-to-peer mode). Rooms
live in memory: restart the process and public rooms reset.

## Run it locally

```sh
npm install
PORT=8080 node server.mjs
```

Health check: `GET /health` → `{ ok, rooms, players }`.

Then in the game: **Online → Public server → `ws://localhost:8080`** →
Connect server → Host public room / pick a room from the list.

## Deploy it free (pick one)

Your game is on GitHub Pages (`https://you.github.io/repo/`); this server
just needs a public `wss://` address players can connect to.

- **Render (free, sleeps when idle):** repo → *New → Web Service* →
  root directory `server`, runtime Node, build `npm install`, start
  `node server.mjs` — or use the repo's `render.yaml` blueprint.
  First visit after idle takes ~30–60 s to wake (the game retries).
- **Fly.io:** `fly launch` in this folder (uses the `Dockerfile`),
  `fly deploy`, then `wss://your-app.fly.dev`.
- **Railway / Koyeb / any PaaS:** point it at the `server/` folder or
  the Dockerfile; set `PORT` if the platform asks (the app reads `$PORT`).
- **A VPS / home PC:** `docker build -t ember-net . && docker run -d -p 8080:8080 ember-net`
  behind your domain/reverse proxy with TLS (`wss://` needs HTTPS certs
  when the game is served over HTTPS — [Caddy](https://caddyserver.com)
  does this automatically).

## Using it

- **Public rooms** show in everyone's lobby list with player counts.
  Host one from the panel ("Host public room"); it stays listed until
  empty.
- **Private code rooms** on the server work like before (type a code,
  Create/Join) but stay unlisted.
- **Invite links** minted in a server room look like
  `https://you.github.io/repo/?room=<id>&server=wss://your-server…` —
  opening one pre-fills everything; friends just press Join.
- The address is remembered per browser (localStorage), or baked into
  the site at build time with `VITE_NET_SERVER=wss://… npm run build`.

## Notes

- State messages are clamped/validated and rate-limited (40/s/client);
  rooms cap at 12 players. Anyone who knows the address can connect —
  run it for friends, and treat your server's chat like any public chat.
- No database, no accounts, no game state persists across restarts.
