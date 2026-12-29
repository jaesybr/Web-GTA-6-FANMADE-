# Ember Shores · Vespera

A single-player 3D browser game set on two coastal islands. Pick up a fare, race across the bridges, fly a helicopter or ride the surf. Vespera has eight jobs and a day–night cycle.

## Run locally

**Double-click `Start Game.bat`.** It installs dependencies on the first run, starts the server and opens [http://127.0.0.1:3000/](http://127.0.0.1:3000/) in your browser. Close the window, or press **Ctrl+C** in it, to stop.

Or from a terminal in the folder containing `package.json`, with [Node.js 24](https://nodejs.org/) installed:

```sh
npm ci
npm run dev
```

Open [http://127.0.0.1:3000/](http://127.0.0.1:3000/) in a browser with WebGL 2. For later sessions, just run `npm run dev`. Press **Ctrl+C** to stop the server.

## Play

Follow the GPS to Lume Market, stop the car, press **F** to get out and talk to Jules with **E**. For another route, open **M → Street guide → Jobs**.

| Action | Keys |
| --- | --- |
| Drive, walk or swim | W A S D |
| Look around / change camera | Mouse / C |
| Seat and column levers (first person) | Aim and drag, or L with the arrows |
| Enter or exit / interact | F / E |
| Handbrake or jump / sprint | Space / Shift |
| Helicopter up / down / landing assist | Space / Shift / F |
| Select gear / aim / fire | 1–5 / right click / left click |
| Rain / time of day / 1× or 10× speed | T / N / O |
| Map and pause / recover | M or Esc / R |

Gamepads and touch controls are supported. Open the map for device-specific controls. Choose **Graphics → Economy** if performance is slow.

Progress saves in your browser. Use **M → Progress → Export** before switching browsers or devices, then **Import** to continue.

## Play online

Press the **Online** button (above the radar) or **Enter** in-game: create a room and share its code or invite link, join a friend's code, or use **Quick play**. Players see each other on foot, in cars, on bikes, in the helicopter and on skimmers, and can chat. Rooms are peer-to-peer (WebRTC) by default; for always-on public rooms, deploy the tiny relay in [`server/`](server/README.md) (free on Render/Fly/Railway) and connect to it from the panel. See [docs/multiplayer.md](docs/multiplayer.md).

## Put it on GitHub Pages

Push the repo to GitHub, set **Settings → Pages → Source: GitHub Actions**, and the included workflow builds and publishes the game on every push to `main`.

## Build

Run `npm run build` and serve the contents of `dist/`. Preview with `npm run preview` at [http://127.0.0.1:4173/](http://127.0.0.1:4173/).

Built with Three.js (MIT). Textures and sky are adapted from [Poly Haven](https://polyhaven.com/) (CC0). Fonts include Archivo and Barlow Condensed (OFL 1.1) and Yellowtail (Apache 2.0). The build includes their license texts.
