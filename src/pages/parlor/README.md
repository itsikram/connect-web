# Chor Police, Call Break, 8 Ball Pool (website)

One shell for the three games. `ChorPoliceGame.js`, `CallBreakGame.js` and `PoolGame.js` are the pages
(routes `/chor-police-game`, `/call-break-game`, `/pool-game`); each is a plug for `ParlorGame`:

`{ key, name, path, definition, sounds, hasRounds, hero, Table }`

- `definition` is the rules object of `lib/<key>.js` (copied from `server/sockets/parlor/`).
- `sounds` is `soundSet(key)` for the card games; pool has a set of its own.
- `Table` draws the match. The shell does the rest: menu, waiting room, invitations, pause, "is away",
  lost connection, result, sound switch, leave or give up.

## Two places a game lives

`hooks/useParlorLinks.js`: online games over the socket, computer and Pass and play games on this device
(`lib/device.js`, saved as `parlor_<key>_games` for the signed-in account, no internet needed).
Game ids of device games start `dev-`. Both speak the protocol of the server.

## The Table component

Mounted while a match is shown, keyed by `epoch:round` (a rematch mounts a new one). It must fill the
box it is given (`flex: 1; min-height: 0`) and never scroll.

| prop | what |
|---|---|
| `state` | the whole state for this viewer (`match`, `players`, `turnSeat`, `mySeat`, `mySeats`, `mode`, `paused`, `lastAction`, `status`) |
| `me` | this player's seat, -1 when not seated |
| `canAct` | true when a person on this device may move now (their turn, not paused, connected) |
| `send(move)` | sends a move; `seq` is added. Resolves with `{ ok, error, state }`; refusals are already shown |
| `sendAim(aim)` | shows the others where this player aims (pool). Nothing comes back |
| `onAim(fn)` | calls `fn({ seat, seq, aim })` for incoming aims; returns the function that stops it |
| `computerTurn` | `null`, or `{ seat, level }` when this device has to work out the computer's shot and `send` it |
| `play(name, { volume })` | plays a sound, respecting the sound switch: cards `lib/sounds.js` (`GAME_SOUNDS[key]`), pool `src/utils/gameSounds/pool.js` |
| `onBusy(bool)` | the table is still showing a move: the result and the turn sound wait |

`computerTurn` is a new object on every render: key effects on `computerTurn?.seat` and `state.match.seq`.
The shell plays `start`, `turn`, `win`, `lose` and `error`; the table plays the rest.

`pool/` is the 8 Ball table: `shotFeed.js` plays the states in order, `aimStore.js` keeps the cue outside React.

## Shared files

`lib/{core,police,callbreak,pool,poolPhysics}.js` are copies of the server's, byte for byte.
`lib/{device,cards,words,sounds}.js` (and `poolBot.js`) are written here and copied to the app.
