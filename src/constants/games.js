/**
 * The games people can invite each other to, for everything around the games
 * themselves: invitations, notifications, links. `inviteType` is the type of
 * the server's notification; a game's page opens one game at `<path>/<id>`.
 */
export const GAMES = [
  { key: "ludo", name: "Ludo", path: "/ludo-game", icon: "fas fa-dice", inviteType: "ludo_invite" },
  { key: "chess", name: "Chess", path: "/chess-game", icon: "fas fa-chess", inviteType: "chess_invite" },
  { key: "carrom", name: "Carrom", path: "/carrom-game", icon: "fas fa-carrom", inviteType: "carrom_invite" },
  { key: "police", name: "Chor Police", path: "/chor-police-game", icon: "fas fa-chor-police", inviteType: "police_invite" },
  { key: "callbreak", name: "Call Break", path: "/call-break-game", icon: "fas fa-call-break", inviteType: "callbreak_invite" },
  { key: "pool", name: "8 Ball Pool", path: "/pool-game", icon: "fas fa-pool-8", inviteType: "pool_invite" },
];
