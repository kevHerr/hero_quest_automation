import re
from collections import deque
from dataclasses import dataclass, field
from threading import RLock
from typing import TypedDict

from flask import Flask, jsonify, request
from flask_socketio import SocketIO, emit, join_room

from dungeon_data import build_wall_edges, dungeon_matrix


class Player(TypedDict):
    id: str
    name: str
    row: int
    col: int
    color: str


@dataclass
class GameRoom:
    players: dict[str, Player] = field(default_factory=dict)


app = Flask(__name__)
socketio = SocketIO(
    app,
    async_mode="threading",
    cors_allowed_origins=[
        "http://127.0.0.1:5173",
        "http://localhost:5173",
    ],
)

rooms: dict[str, GameRoom] = {}
player_rooms: dict[str, str] = {}
state_lock = RLock()
wall_edges = build_wall_edges(dungeon_matrix)
room_code_pattern = re.compile(r"^[A-Z0-9_-]{1,16}$")
player_colors = [
    "#f0a35e",
    "#8fd3c7",
    "#d99bdb",
    "#f2d36b",
    "#84a9e8",
    "#e77e83",
    "#9fce78",
    "#d6a77a",
]
max_players_per_room = 8


def find_spawn_position(room: GameRoom) -> tuple[int, int] | None:
    rows, cols = len(dungeon_matrix), len(dungeon_matrix[0])
    start: tuple[int, int] = (9, 0)
    queue: deque[tuple[int, int]] = deque([start])
    visited: set[tuple[int, int]] = {start}
    occupied = {(player["row"], player["col"]) for player in room.players.values()}

    while queue:
        row, col = queue.popleft()
        if dungeon_matrix[row][col] == 0 and (row, col) not in occupied:
            return row, col

        for delta_row, delta_col in ((0, 1), (1, 0), (0, -1), (-1, 0)):
            next_row, next_col = row + delta_row, col + delta_col
            next_cell = (next_row, next_col)
            edge = tuple(sorted(((row, col), next_cell)))
            if (
                0 <= next_row < rows
                and 0 <= next_col < cols
                and dungeon_matrix[next_row][next_col] == 0
                and edge not in wall_edges
                and next_cell not in visited
            ):
                visited.add(next_cell)
                queue.append(next_cell)

    return None


def broadcast_state(room_code: str, room: GameRoom) -> None:
    socketio.emit("state", {"players": list(room.players.values())}, to=room_code)


def send_game_error(message: str, sid: str | None = None) -> None:
    emit("game_error", {"message": message}, to=sid)


def current_socket_id() -> str:
    sid = getattr(request, "sid", None)
    if not isinstance(sid, str):
        raise RuntimeError("Socket.IO session ID is unavailable in this handler.")
    return sid


@app.get("/api/health")
def health():
    return jsonify(status="ok")


@app.get("/api/map")
def get_map():
    walls = [
        [list(first_cell), list(second_cell)]
        for first_cell, second_cell in sorted(wall_edges)
    ]
    return jsonify(matrix=dungeon_matrix, walls=walls)


@socketio.on("join_table")
def handle_join_table(payload):
    sid = current_socket_id()
    if not isinstance(payload, dict):
        return {"ok": False, "message": "A table code and player name are required."}

    room_code = payload.get("roomCode")
    name = payload.get("name")
    if not isinstance(room_code, str) or not isinstance(name, str):
        return {"ok": False, "message": "A table code and player name are required."}

    room_code = room_code.strip().upper()
    name = name.strip()
    if not room_code_pattern.fullmatch(room_code):
        return {
            "ok": False,
            "message": "Table codes must be 1-16 letters, numbers, underscores, or hyphens.",
        }
    if not name or len(name) > 18:
        return {"ok": False, "message": "Names must be between 1 and 18 characters."}

    with state_lock:
        if sid in player_rooms:
            return {"ok": False, "message": "You are already in a table."}
        room = rooms.get(room_code, GameRoom())
        if len(room.players) >= max_players_per_room:
            return {"ok": False, "message": "This table is full."}

        spawn = find_spawn_position(room)
        if spawn is None:
            return {
                "ok": False,
                "message": "There are no free aisle tiles for another player.",
            }

        player: Player = {
            "id": sid,
            "name": name,
            "row": spawn[0],
            "col": spawn[1],
            "color": player_colors[len(room.players) % len(player_colors)],
        }
        room.players[sid] = player
        rooms[room_code] = room
        player_rooms[sid] = room_code
        join_room(room_code)
        broadcast_state(room_code, room)
        return {"ok": True, "selfId": sid}


@socketio.on("move")
def handle_move(payload):
    sid = current_socket_id()
    if not isinstance(payload, dict):
        send_game_error("Move coordinates must be provided.", sid)
        return

    row, col = payload.get("row"), payload.get("col")
    if type(row) is not int or type(col) is not int:
        send_game_error("Move coordinates must be integers.", sid)
        return

    with state_lock:
        room_code = player_rooms.get(sid)
        if room_code is None:
            send_game_error("Join a table before moving.", sid)
            return

        room = rooms[room_code]
        current = room.players[sid]
        if abs(current["row"] - row) + abs(current["col"] - col) != 1:
            send_game_error("Move one adjacent tile at a time.", sid)
            return
        if not (0 <= row < len(dungeon_matrix) and 0 <= col < len(dungeon_matrix[0])):
            send_game_error("That tile is outside the map.", sid)
            return
        if dungeon_matrix[row][col] != 0:
            send_game_error("Players can currently move only through aisles.", sid)
            return

        edge = tuple(sorted(((current["row"], current["col"]), (row, col))))
        if edge in wall_edges:
            send_game_error("A wall blocks that move.", sid)
            return
        if any(
            other_id != sid and other["row"] == row and other["col"] == col
            for other_id, other in room.players.items()
        ):
            send_game_error("That aisle tile is occupied.", sid)
            return

        current["row"], current["col"] = row, col
        broadcast_state(room_code, room)


@socketio.on("disconnect")
def handle_disconnect(_reason: str | None = None):
    del _reason
    sid = current_socket_id()
    with state_lock:
        room_code = player_rooms.pop(sid, None)
        if room_code is None:
            return

        room = rooms[room_code]
        room.players.pop(sid, None)
        if room.players:
            broadcast_state(room_code, room)
        else:
            rooms.pop(room_code, None)


if __name__ == "__main__":
    socketio.run(
        app,
        host="127.0.0.1",
        port=8000,
        debug=True,
        allow_unsafe_werkzeug=True,
    )
