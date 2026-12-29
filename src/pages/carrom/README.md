# Carrom

`/carrom-game` is the menu, `/carrom-game/:gameId` opens a game. The server
hosts every game (`server/sockets/carrom`), also those against the computer and
on one device, so all of them are saved and can be continued anywhere.

- `CarromGame.js` picks the screen; `components/MenuScreen.js` and
  `components/GameScreen.js` are the two screens.
- `components/Table.js` is the board: a drawing that never changes
  (`BoardArt.js`), the pieces on top of it (`Pieces.js`, made once by React and
  then only moved), and the aim (`AimLayer.js`).
- `hooks/useAim.js` holds the place of the striker and the aim in a small store,
  so a moving finger redraws the aim and nothing else.
- `hooks/useCarromGame.js` follows the server's `carrom:state` and sends actions.
  A shot is four whole numbers; the server and every device play it out with the
  same physics.
- `hooks/useComputerPlayer.js` works out the computer's shot on this device
  (`lib/bot.js`), shows it being aimed, and sends it like any other shot.
- `lib/tableFeed.js` turns states into shots that play, pieces that come back,
  and events for sounds and effects.
- `lib/view.js` (only here) turns the board for the player on the other side.

`physics.js` and `rules.js` have identical copies on the server and in the app;
`bot.js`, `tableFeed.js`, `art.js` and `words.js` in the app
(`expo-connect-app/src/lib/carrom`): change all of them. The sounds are
in `src/utils/gameSounds` (`heard.js` says which one, `carrom.js` how it is made);
the app has a copy and makes its sound files from it (`scripts/generate-game-sounds.js`).

Shared with chess: the look (`../chess/ChessGame.css`), header, dialogs, people
picker, seat editor and invitations. Shared with Ludo: its socket, connection
check, voice chat and people search.
