import { io } from 'socket.io-client'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'
import type { Socket } from 'socket.io-client'
import './App.css'

type CellPosition = [row: number, col: number]
type Wall = [CellPosition, CellPosition]

type Board = {
  matrix: number[][]
  walls: Wall[]
}

type Player = {
  id: string
  name: string
  row: number
  col: number
  color: string
}

type JoinResult =
  | { ok: true; selfId: string }
  | { ok: false; message: string }

type ServerState = {
  players: Player[]
}

const tileSize = 32
const roomColors = [
  '#6c493b',
  '#7b484a',
  '#4c7776',
  '#9a503a',
  '#666b75',
  '#9a762f',
  '#666d43',
  '#587d83',
  '#554b45',
  '#a26b39',
  '#687448',
  '#8b762f',
  '#597477',
  '#687b79',
  '#98514a',
  '#83734b',
  '#68737a',
  '#9c573e',
  '#81703b',
  '#9b645a',
  '#8b7037',
  '#547d57',
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isCellPosition(value: unknown): value is CellPosition {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === 'number' &&
    Number.isInteger(value[0]) &&
    typeof value[1] === 'number' &&
    Number.isInteger(value[1])
  )
}

function isBoard(value: unknown): value is Board {
  if (!isRecord(value) || !Array.isArray(value.matrix) || !Array.isArray(value.walls)) {
    return false
  }

  const matrix = value.matrix
  const columns = Array.isArray(matrix[0]) ? matrix[0].length : 0
  const validMatrix =
    matrix.length > 0 &&
    columns > 0 &&
    matrix.every(
      (row) =>
        Array.isArray(row) &&
        row.length === columns &&
        row.every((cell) => typeof cell === 'number' && Number.isInteger(cell)),
    )
  const validWalls = value.walls.every(
    (wall) =>
      Array.isArray(wall) &&
      wall.length === 2 &&
      isCellPosition(wall[0]) &&
      isCellPosition(wall[1]),
  )

  return validMatrix && validWalls
}

function isPlayer(value: unknown): value is Player {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.row === 'number' &&
    Number.isInteger(value.row) &&
    typeof value.col === 'number' &&
    Number.isInteger(value.col) &&
    typeof value.color === 'string'
  )
}

function isServerState(value: unknown): value is ServerState {
  if (!isRecord(value)) return false
  return (
    Array.isArray(value.players) &&
    value.players.every(isPlayer)
  )
}

function isGameError(value: unknown): value is { message: string } {
  return isRecord(value) && typeof value.message === 'string'
}

function isJoinResult(value: unknown): value is JoinResult {
  if (!isRecord(value)) return false
  if (value.ok === true) return typeof value.selfId === 'string'
  return value.ok === false && typeof value.message === 'string'
}

function App() {
  const [board, setBoard] = useState<Board | null>(null)
  const [boardError, setBoardError] = useState('')
  const [playerName, setPlayerName] = useState('Adventurer')
  const [roomCode, setRoomCode] = useState('HERO')
  const [players, setPlayers] = useState<Player[]>([])
  const [selfId, setSelfId] = useState('')
  const [connectionState, setConnectionState] = useState<
    'disconnected' | 'connecting' | 'connected'
  >('disconnected')
  const [connectionNotice, setConnectionNotice] = useState('')
  const socketRef = useRef<Socket | null>(null)

  useEffect(() => {
    const controller = new AbortController()

    fetch('/api/map', { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`Map request failed (${response.status}).`)
        return response.json() as Promise<unknown>
      })
      .then((data) => {
        if (!isBoard(data)) throw new Error('The server returned an invalid map.')
        setBoard(data)
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return
        setBoardError(error instanceof Error ? error.message : 'Could not load the map.')
      })

    return () => controller.abort()
  }, [])

  useEffect(
    () => () => {
      socketRef.current?.disconnect()
    },
    [],
  )

  const roomLabels = useMemo(() => {
    if (!board) return []

    const rooms = new Map<number, { row: number; col: number; count: number }>()
    board.matrix.forEach((row, rowIndex) => {
      row.forEach((value, colIndex) => {
        if (value === 0) return
        const center = rooms.get(value) ?? { row: 0, col: 0, count: 0 }
        center.row += rowIndex
        center.col += colIndex
        center.count += 1
        rooms.set(value, center)
      })
    })

    return Array.from(rooms, ([id, center]) => ({
      id,
      row: center.row / center.count,
      col: center.col / center.count,
    }))
  }, [board])

  const self = players.find((player) => player.id === selfId)
  const occupiedCells = new Set(
    players.filter((player) => player.id !== selfId).map((player) => `${player.row},${player.col}`),
  )
  const canJoin =
    Boolean(board) &&
    connectionState === 'disconnected' &&
    playerName.trim().length > 0 &&
    roomCode.trim().length > 0

  function joinRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canJoin) return

    const room = roomCode.trim().toUpperCase()
    const name = playerName.trim()
    setConnectionState('connecting')
    setConnectionNotice('Opening a line to the table...')

    const socket = io(window.location.origin, { path: '/socket.io' })
    socketRef.current = socket

    socket.on('connect', () => {
      setConnectionState('connecting')
      socket.emit('join_table', { roomCode: room, name }, (result: unknown) => {
        if (!isJoinResult(result)) {
          setConnectionNotice('The server returned an invalid join response.')
          socket.disconnect()
          return
        }
        if (!result.ok) {
          setConnectionNotice(result.message)
          socket.disconnect()
          return
        }
        setSelfId(result.selfId)
        setConnectionState('connected')
        setConnectionNotice('You are at the table. Move one aisle tile at a time.')
      })
    })

    socket.on('state', (payload: unknown) => {
      if (!isServerState(payload)) {
        setConnectionNotice('The server sent an invalid game update.')
        return
      }

      setPlayers(payload.players)
      setConnectionState('connected')
      setConnectionNotice('')
    })

    socket.on('game_error', (payload: unknown) => {
      if (!isGameError(payload)) {
        setConnectionNotice('The server sent an invalid error response.')
        return
      }
      setConnectionNotice(payload.message)
    })

    socket.on('connect_error', () => {
      setConnectionNotice('Could not reach the game server. Check that it is running.')
      setConnectionState('disconnected')
      if (socketRef.current === socket) socketRef.current = null
      socket.disconnect()
    })

    socket.on('disconnect', () => {
      if (socketRef.current === socket) socketRef.current = null
      setConnectionState('disconnected')
      setSelfId('')
      setPlayers([])
    })

    socket.io.on('reconnect_attempt', () => {
      setConnectionState('connecting')
      setConnectionNotice('Reconnecting to the table...')
    })
  }

  function leaveRoom() {
    socketRef.current?.disconnect()
    socketRef.current = null
    setConnectionState('disconnected')
    setSelfId('')
    setPlayers([])
    setConnectionNotice('')
  }

  function requestMove(row: number, col: number) {
    const socket = socketRef.current
    if (!socket?.connected) return

    socket.emit('move', { row, col })
    setConnectionNotice('Move sent...')
  }

  function handleMoveKey(event: KeyboardEvent<SVGRectElement>, row: number, col: number) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      requestMove(row, col)
    }
  }

  const connectionLabel =
    connectionState === 'connected'
      ? 'LIVE'
      : connectionState === 'connecting'
        ? 'CONNECTING'
        : 'OFFLINE'

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Hero Quest home">
          <span className="brand-mark">HQ</span>
          <span className="brand-name">
            HERO QUEST
            <small>MULTIPLAYER TABLE</small>
          </span>
        </a>
        <div className={`connection-pill connection-pill--${connectionState}`}>
          <span className="connection-dot" />
          {connectionLabel}
        </div>
      </header>

      <section className="intro">
        <div>
          <p className="eyebrow">THE DUNGEON AWAITS</p>
          <h1>Gather your party.</h1>
          <p className="intro-copy">
            Step into the halls together. Join a table, find your token, and explore the board.
          </p>
        </div>
        <div className="room-badge">
          <span className="room-badge__icon" aria-hidden="true">⌘</span>
          <span>
            <small>TABLE CODE</small>
            <strong>{roomCode.trim().toUpperCase() || '------'}</strong>
          </span>
        </div>
      </section>

      <section className="game-layout" aria-label="Multiplayer dungeon board">
        <div className="board-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">TACTICAL MAP</p>
              <h2>The old stronghold</h2>
            </div>
            <div className="map-dimensions">
              <span>{board ? `${board.matrix[0].length} × ${board.matrix.length}` : '—'}</span>
              <small>TILES</small>
            </div>
          </div>

          {boardError ? (
            <div className="map-message map-message--error" role="alert">
              <strong>Map unavailable</strong>
              <span>{boardError} Start the Python game server and reload.</span>
            </div>
          ) : !board ? (
            <div className="map-message">Loading the dungeon map...</div>
          ) : (
            <div className="board-scroll">
              <svg
                className="board-canvas"
                viewBox={`0 0 ${board.matrix[0].length * tileSize} ${board.matrix.length * tileSize}`}
                role="img"
                aria-label="Dungeon map. Rooms are colored, aisles are dark, and pale lines are walls."
              >
                <title>Dungeon map</title>
                {board.matrix.map((row, rowIndex) =>
                  row.map((value, colIndex) => (
                    <rect
                      key={`tile-${rowIndex}-${colIndex}`}
                      x={colIndex * tileSize}
                      y={rowIndex * tileSize}
                      width={tileSize}
                      height={tileSize}
                      fill={value === 0 ? '#343a3e' : roomColors[(value - 1) % roomColors.length]}
                      className={value === 0 ? 'map-tile map-tile--aisle' : 'map-tile'}
                    />
                  )),
                )}

                <g className="room-labels" aria-hidden="true">
                  {roomLabels.map((room) => (
                    <text
                      key={`room-${room.id}`}
                      x={(room.col + 0.5) * tileSize}
                      y={(room.row + 0.5) * tileSize}
                      textAnchor="middle"
                      dominantBaseline="central"
                    >
                      {room.id}
                    </text>
                  ))}
                </g>

                <g className="wall-edges" aria-hidden="true">
                  {board.walls.map(([[rowA, colA], [rowB, colB]], index) => {
                    const isHorizontal = rowA !== rowB
                    const x1 = (colA + (isHorizontal ? 0 : 1)) * tileSize
                    const y1 = (rowA + (isHorizontal ? 1 : 0)) * tileSize
                    const x2 = (colB + (isHorizontal ? 1 : 0)) * tileSize
                    const y2 = (rowB + (isHorizontal ? 0 : 1)) * tileSize
                    return (
                      <line
                        key={`wall-${index}`}
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        className="wall-edge"
                      />
                    )
                  })}
                </g>

                {connectionState === 'connected' &&
                  self &&
                  board.matrix.map((row, rowIndex) =>
                    row.map((value, colIndex) => {
                      const adjacent =
                        Math.abs(self.row - rowIndex) + Math.abs(self.col - colIndex) === 1
                      const isOpen =
                        value === 0 && !occupiedCells.has(`${rowIndex},${colIndex}`)
                      if (!adjacent || !isOpen) return null

                      return (
                        <rect
                          key={`move-${rowIndex}-${colIndex}`}
                          x={colIndex * tileSize + 2}
                          y={rowIndex * tileSize + 2}
                          width={tileSize - 4}
                          height={tileSize - 4}
                          className="move-target"
                          role="button"
                          tabIndex={0}
                          aria-label={`Move to aisle row ${rowIndex + 1}, column ${colIndex + 1}`}
                          onClick={() => requestMove(rowIndex, colIndex)}
                          onKeyDown={(event) => handleMoveKey(event, rowIndex, colIndex)}
                        />
                      )
                    }),
                  )}

                <g className="player-tokens">
                  {players.map((player) => (
                    <g
                      key={player.id}
                      transform={`translate(${(player.col + 0.5) * tileSize}, ${(player.row + 0.5) * tileSize})`}
                    >
                      <title>
                        {player.name}
                        {player.id === selfId ? ' (you)' : ''}
                      </title>
                      <circle r="10.5" fill={player.color} className="player-token" />
                      <text className="player-initial">
                        {player.name.slice(0, 1).toUpperCase()}
                      </text>
                      <text y="21" className="player-name">
                        {player.name}
                      </text>
                    </g>
                  ))}
                </g>
                <rect
                  x="1"
                  y="1"
                  width={board.matrix[0].length * tileSize - 2}
                  height={board.matrix.length * tileSize - 2}
                  className="board-outline"
                />
              </svg>
            </div>
          )}

          <div className="map-legend" aria-label="Map legend">
            <span><i className="legend-swatch legend-swatch--aisle" /> Aisle</span>
            <span><i className="legend-swatch legend-swatch--room" /> Room</span>
            <span><i className="legend-wall" /> Wall</span>
            <span><i className="legend-token" /> Player</span>
          </div>
        </div>

        <aside className="side-panel">
          <section className="card join-card">
            <div className="card-heading">
              <div>
                <p className="eyebrow">YOUR PARTY</p>
                <h2>Join a table</h2>
              </div>
              <span className="card-icon" aria-hidden="true">↗</span>
            </div>
            <form onSubmit={joinRoom}>
              <label htmlFor="player-name">Adventurer name</label>
              <input
                id="player-name"
                value={playerName}
                onChange={(event) => setPlayerName(event.target.value)}
                maxLength={18}
                disabled={connectionState !== 'disconnected'}
                autoComplete="nickname"
                required
              />
              <label htmlFor="room-code">Table code</label>
              <input
                id="room-code"
                value={roomCode}
                onChange={(event) => setRoomCode(event.target.value.toUpperCase())}
                maxLength={16}
                disabled={connectionState !== 'disconnected'}
                autoComplete="off"
                required
              />
              {connectionState === 'disconnected' ? (
                <button className="primary-button" type="submit" disabled={!canJoin}>
                  <span>Enter the dungeon</span>
                  <span aria-hidden="true">→</span>
                </button>
              ) : (
                <button className="secondary-button" type="button" onClick={leaveRoom}>
                  Leave this table
                </button>
              )}
            </form>
            <p className="connection-notice" aria-live="polite">
              {connectionNotice ||
                (connectionState === 'disconnected'
                  ? 'Share the same table code to meet up with friends.'
                  : '')}
            </p>
          </section>

          <section className="card party-card">
            <div className="card-heading">
              <div>
                <p className="eyebrow">IN THIS ROOM</p>
                <h2>Party members</h2>
              </div>
              <span className="player-count">{players.length}/8</span>
            </div>
            {players.length === 0 ? (
              <div className="empty-party">
                <span className="empty-party__icon" aria-hidden="true">♙</span>
                <p>No adventurers yet.</p>
                <small>Join the table to place your token.</small>
              </div>
            ) : (
              <ul className="player-list">
                {players.map((player) => (
                  <li key={player.id} className="player-row">
                    <span className="roster-token" style={{ backgroundColor: player.color }}>
                      {player.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="roster-name">
                      {player.name}
                      {player.id === selfId && <small>YOU</small>}
                    </span>
                    <span className="roster-position">
                      {player.row + 1}:{player.col + 1}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rules-note">
            <span className="rules-note__mark" aria-hidden="true">i</span>
            <p>
              <strong>How to move</strong>
              {connectionState === 'connected' && self
                ? 'Select a glowing aisle beside your token. Movement is shared live with your party.'
                : 'Join a table to place your token. Movement is shared live with everyone in the room.'}
            </p>
          </section>
        </aside>
      </section>

      <footer className="footer-note">
        <span>THE OLD WORLD IS NEVER QUIET</span>
        <span>ROOMS {roomLabels.length} <i /> WALLS {board?.walls.length ?? '—'}</span>
      </footer>
    </main>
  )
}

export default App
