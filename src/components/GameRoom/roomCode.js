import { GAMES } from "../../constants/games";

const LENGTH = 8;
const BANGLA = "০১২৩৪৫৬৭৮৯";

/** The digits somebody typed or pasted, at most one room ID: "1234-5678" and "১২৩৪ ৫৬৭৮" count too. */
export const codeDigits = (text) =>
  String(text || "")
    .replace(/[০-৯]/g, (digit) => BANGLA.indexOf(digit))
    .replace(/\D/g, "")
    .slice(0, LENGTH);

/** "12345678" as people read it out: "1234 5678". */
export const spacedCode = (code) => codeDigits(code).replace(/^(\d{4})(?=\d)/, "$1 ");

export const isWholeCode = (code) => codeDigits(code).length === LENGTH;

/** The page of one game, or null for a game this version doesn't know. */
export const roomPath = (game, gameId) => {
  const known = GAMES.find(({ key }) => key === game);
  return known && gameId ? `${known.path}/${encodeURIComponent(gameId)}` : null;
};

/** What goes along when the host shares the room. The password never does. */
export const shareText = ({ name, code, locked }) =>
  `Play ${name} with me on Connect. Room ID: ${spacedCode(code)}${locked ? " (ask me for the password)" : ""}`;
