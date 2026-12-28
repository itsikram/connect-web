// What the AI agent needs to know about Chor Police, Call Break and 8 Ball Pool.
// `words` and `bangla` are how people name the game, as regex sources.

const invite = (connect) => ({
  kind: "invite",
  profileId: connect._id,
  name: connect.fullName,
  avatar: connect.profilePic,
});

export const PARLOR_AGENT = [
  {
    id: "CHORPOLICE",
    key: "police",
    name: "Chor Police",
    path: "/chor-police-game",
    icon: "fa-chor-police",
    emoji: "🕵️",
    start: "start_chor_police",
    words: "chor[\\s-]*(?:police|pulis|pulish)",
    bangla: "চোর[\\s-]*পুলিশ",
    create: (connect) => ({ seats: [invite(connect), { kind: "open" }, { kind: "open" }] }),
  },
  {
    id: "CALLBREAK",
    key: "callbreak",
    name: "Call Break",
    path: "/call-break-game",
    icon: "fa-call-break",
    emoji: "🃏",
    start: "start_call_break",
    words: "(?:call[\\s-]*break|kol[\\s-]*br[ae]k)",
    bangla: "কল\\s*ব্রেক",
    create: (connect) => ({ seats: [invite(connect), { kind: "open" }, { kind: "open" }] }),
  },
  {
    id: "POOL",
    key: "pool",
    name: "8 Ball Pool",
    path: "/pool-game",
    icon: "fa-pool-8",
    emoji: "🎱",
    start: "start_pool",
    words: "(?:(?:8|eight)[\\s-]*ball(?:\\s+pool)?|pool)",
    bangla: "(?:(?:৮|8|এইট)\\s*)?(?:বল\\s*)?পুল",
    create: (connect) => ({ seats: [invite(connect)] }),
  },
];

/** The game a name is about, or undefined. */
export const parlorGameOf = (text) =>
  PARLOR_AGENT.find((game) => new RegExp(`^(?:${game.words}|${game.bangla})`, "iu").test(String(text || "")));

export const PARLOR_INVITE_ACTIONS = PARLOR_AGENT.map((game) => `INVITE_${game.id}`);
export const PARLOR_CREATE_ACTIONS = PARLOR_AGENT.map((game) => `CREATE_${game.id}`);
