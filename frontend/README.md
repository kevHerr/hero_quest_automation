# Hero Quest multiplayer table

The front end is a React + TypeScript app built with Vite. It renders the shared
Python dungeon map as an SVG board and uses Socket.IO for live player positions.
The Flask-SocketIO server is authoritative for room membership and movement.

## Run locally

From the repository root, install the Python server dependencies and start the
API/WebSocket server:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe server.py
```

In another terminal:

```powershell
Set-Location frontend
npm install
npm run dev
```

Open the Vite URL shown in the terminal in two browser tabs. Join both tabs with
the same table code and different names. Select one of the highlighted adjacent
aisle tiles to move; all players in that room receive the updated position.

The game server is authoritative for movement and blocks moves through walls,
into rooms, outside the board, or onto another player's tile. Room state is
currently held in memory and is cleared when the server restarts. This is a
local development prototype, not a production deployment.

## Endpoints and messages

- `GET /api/map` returns the shared tile matrix and wall edges.
- `GET /api/health` reports whether the server is running.
- The Socket.IO `join_table` event joins a room with `roomCode` and `name`.
- Clients send `move` events with `{"row":9,"col":1}` to move one tile.
- The server broadcasts `state` events with the room's players and that
  connection's `selfId`; invalid actions receive a `game_error` event.
