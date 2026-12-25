# Chess

`/chess-game` is the menu, `/chess-game/:gameId` opens a game. The server hosts
every game (`server/sockets/chess`), also those against the computer and on one
device, so all of them are saved and can be continued anywhere.

- `ChessGame.js` picks the screen; `components/MenuScreen.js` and
  `components/GameScreen.js` are the two screens.
- `hooks/useChessGame.js` follows the server's `chess:state` and sends actions.
- `hooks/useComputerPlayer.js` works out the computer's move on this device
  (`lib/engine.js`, in a worker) and sends it like any other move.
- `lib/boardFeed.js` turns states into pieces that slide, captured pieces that
  fade, looking back, and events for sounds and effects.
- `lib/pieces.js` holds our own drawings of the pieces, `lib/sounds.js` the
  recipes of the sounds.

`engine.js`, `boardFeed.js`, `pieces.js` and `sounds.js` have identical copies
in the app (`expo-connect-app/src/lib/chess`): change both.

Shared with Ludo: its socket, connection check, voice chat and people search
(`../ludo/hooks`).
