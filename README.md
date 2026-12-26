# slop-chess

A two-player browser chess game, playable on one device or online in a private room. The board and pieces are rendered in real time using analytic ray intersections in a WebGL 2 fragment shader, with ray-traced hard shadows, adjustable lights, and procedural wood. No chess engine is required.

## Demo

![A complete chess game shown with different cameras and lighting](demo/chess-game.gif)

[Watch video with sound](demo/chess-game.mp4) · [Opening](demo/opening.png) · [Top-down view](demo/top-down.png) · [Checkmate](demo/checkmate.png)

Replay of the 1858 Opera Game, played through checkmate in the app with controls hidden. The video uses the app's synthesized move, capture, check, and checkmate sounds; the GIF has no audio.

## Play now

- [On-device play — GitHub Pages](https://ezmata-101.github.io/slop-chess-rt/): two players sharing one device.
- [Online multiplayer — Render](https://slop-chess-rt.onrender.com/): create a game and share the invite link.

The GitHub Pages version is currently for on-device play only. Online multiplayer requires the separately hosted server described below.

## Run

Requires Node.js 18+ and a browser with WebGL 2.

```sh
cd ray-traced-chess
npm install
npm run build
npm start
```

Open `http://localhost:3000`. For development, run `npm run dev` and open the Vite address. This starts the game server automatically; restarting Vite resets its online rooms. Run `npm test` for the focused tests.

## Play
-- AI SLOPPP
Click a piece and then a highlighted square. Drag the board to orbit; scroll or use the + / − buttons to zoom. **Controls** shows or hides the independently scrolling game panel while the board stays visible. Use the fullscreen button in the board's upper-right corner to expand it, and press Escape or the button again to exit. If native fullscreen is unavailable, the board fills the browser window instead. Expand **Settings** to adjust up to four lights, render quality, camera presets, and diagnostic views. The statistics overlay reports accumulation progress and frame intervals while rendering; GPU time and ray counts are not measured. Each light has its own color, intensity, position, and shadow toggle. X moves left/right, Y is height, and positive Z is toward White's starting side. **Reset lights** restores the original two-light setup. **Save scene** stores the lights and camera in this browser; the saved scene is restored on future visits and can be reapplied with **Load saved scene**. Saving replaces the previous saved scene, without affecting the other player. Expand **Play with keyboard** to select squares using keyboard-accessible buttons; this board is also available if WebGL 2 cannot start. Undo takes back one half-move. New game resets the position.

To play remotely, choose **Create online game** and share the invite link with one other player. The creator plays White; the first person to open the link plays Black. Moves are validated by the server, and both players must approve an undo or new game. The game reconnects after a temporary disconnect; keep the same browser tab to retain your seat. The invite link grants access to the game, so share it only with your opponent. Lighting and camera settings are independent for each player.

Choose 3, 5, 10, or custom minutes per player and an optional increment under **Time control** before starting. Online rooms use the creator's settings. White's first move starts Black's clock; the increment is added after every move, including the first. A player who runs out of time loses. Local clocks continue while the page is in the background. Online clocks are server-authoritative and pause when a disconnect is detected, resuming when both players reconnect; network failures may take up to two heartbeat cycles (about 50 seconds) to detect. Server restarts still end the room.

An undo requires the other player's approval, including on a shared device. Clocks keep running while a request is pending. An approved undo retains both current clock times and any increments already awarded, then starts the clock for the side to move; if the first move is undone, White's clock is already running. A timeout ends the match and requires a new game. Local new games reset immediately; online new games require approval. Scores show captured-piece points (pawn 1, knight/bishop 3, rook 5, queen 9) and the current on-board material advantage, including promotions. The lock button prevents camera orbit, zoom, presets, reset, and restoring a saved camera until unlocked; moves remain enabled.

Captured pieces appear on the tabletop at the sides of the board: black pieces on the right, starting near White's end, and white pieces on the left, starting near Black's end. These directions are from White's perspective and stay fixed as the camera orbits. Captures also appear in the capturing player's list. The view gradually widens as a capture row fills. Check and checkmate are announced in the game status and highlighted on the board. Move, capture, check, and checkmate sounds can be muted with **Sound on/off**; browsers require an interaction with the page before sound can play.

The rules are supplied by `chess.js`, including castling, en passant, promotion, checkmate, and draw detection. There is no computer opponent. The game state lives separately from the renderer in `src/game.js`, providing a place for a future engine integration.

The WebGL shader traces analytic primitives and a bounded distance-field knight with jittered camera rays, sampled area-light shadows, a Fresnel/GGX material model, and one reflected ray per visible surface. Samples progressively accumulate in linear light (8, 16, or 32 samples for Performance, Balanced, and High); changes to the position, camera, lighting, or viewport restart accumulation. Clock ticks and status-only updates do not restart rendering or rebuild the keyboard board. The image is tone-mapped and converted to sRGB for display. Balanced and Performance render below native resolution; higher settings and shadow-casting lights cost more GPU time. Float accumulation is used when supported, otherwise an 8-bit target can introduce banding.

The scene remains an approximation, not a full path tracer: ambient light and the procedural environment are approximations, reflected surfaces do not cast secondary shadows, and there is no HDR image import, multi-bounce diffuse global illumination, denoising, depth of field, or animation. The geometry and materials are procedural, not scanned assets; a per-piece bounding sphere limits intersection work rather than a BVH. Frame rate in the overlay measures animation-frame intervals, not GPU execution time. Scene settings remain in browser storage until overwritten or the browser's site data is cleared.

## Deployment

### GitHub Pages: on-device play

The workflow in `.github/workflows/pages.yml` builds and deploys this directory as a standalone repository. Changes are published after you commit and push them:

1. Push this repository to GitHub with `main` as its default branch. If you use another branch, update the workflow's `push.branches` value.
2. In the GitHub repository, open **Settings → Pages** and choose **GitHub Actions** as the source.
3. Run **Deploy GitHub Pages** from the **Actions** tab if it has not already run. Its deployment URL is shown in the workflow. The current link is https://ezmata-101.github.io/slop-chess-rt/.

The page runs the chess game in the browser for two players on one device. The online-game button is disabled unless a multiplayer server is configured. GitHub Pages cannot itself run the Node.js or WebSocket server.

### Online multiplayer

For a single hosted application, deploy one Node.js web service with build command `npm ci --include=dev && npm run build` and start command `npm start`. The server listens on `0.0.0.0` and uses the `PORT` environment variable (default `3000`). Configure the hosting proxy to forward WebSocket upgrades at `/ws` and preserve the `Host` header. Use HTTPS so the browser uses encrypted WebSockets (`wss:`). The application and multiplayer server then share the same origin; no additional configuration is needed.

Alternatively, keep the frontend on GitHub Pages and deploy the same Node.js service separately:

1. Configure the service with `CHESS_ALLOWED_ORIGINS` set to the Pages site's final **origin**, without the repository path or trailing slash. The GitHub Pages link currently redirects to `https://mobaswir.live`, so use that origin if the redirect remains in place. Multiple explicitly trusted origins can be separated by commas; wildcard origins are not supported.
2. In the GitHub repository, open **Settings → Secrets and variables → Actions → Variables** and add `MULTIPLAYER_SERVER_URL` with the Render service's HTTPS origin: `https://slop-chess-rt.onrender.com`.
3. Re-run **Deploy GitHub Pages** so the frontend is rebuilt with the server URL. Open the deployed page and use **Create online game** to share an invite. The server's `/api/health` endpoint can be used to check whether it is running.

For the Pages workflow, this `ray-traced-chess` directory must be the root of the GitHub repository. If it is instead committed inside another repository, adapt the workflow location, working directory, and Pages artifact path. For a separate backend service, set the hosting provider's root directory to whichever directory contains this project's `package.json`.

Rooms and games are held in process memory: a server restart loses them, and multiple instances will not share them. A room is removed five minutes after both players disconnect; reconnecting either player in that time keeps it available. A newly created room also expires after five minutes if nobody joins. Disconnect detection can take about 50 seconds after a network failure. The server permits up to 1,000 rooms. A durable shared store and coordinated connections would be needed for persistence or horizontal scaling. There are no accounts, matchmaking, or spectators. Refreshing an online room in the same tab reconnects to its game; refreshing local play starts a new game.
