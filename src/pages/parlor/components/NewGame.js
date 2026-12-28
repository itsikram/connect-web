import React, { useState } from "react";
import { useConnectSearch } from "../../ludo/hooks/useConnectSearch";
import { LEVEL_NAMES, LEVEL_TEXT, ROUND_CHOICES, SEAT_COUNT, firstName } from "../lib/words";
import ConnectPicker from "./ConnectPicker";
import { Button, Choices, Dialog, Levels } from "./parts";

export const MODES = [
  { id: "computer", title: "Play with computer", text: "Works without internet", tab: "Computer", icon: "fa-robot" },
  { id: "local", title: "Pass and play", text: "Friends on this device", tab: "Same device", icon: "fa-mobile-alt" },
  { id: "online", title: "Play online", text: "Invite connects, wherever they are", tab: "Connects", icon: "fa-globe" },
];

export const setupKey = (key) => `parlor_${key}_setup`;

const readLast = (key) => {
  try {
    return JSON.parse(localStorage.getItem(setupKey(key))) || {};
  } catch (_e) {
    return {};
  }
};

/** The seats beside the host for a new game, as the server and the device want them. */
export const seatsFor = ({ mode, count, level, friends, people, fill }) => {
  const others = count - 1;
  const seats = [];
  for (let i = 0; i < others; i += 1) {
    if (mode === "computer") seats.push({ kind: "bot", level });
    else if (mode === "local") {
      const friend = friends[i];
      seats.push(friend.bot ? { kind: "bot", level } : { kind: "local", name: friend.name.trim() || `Player ${i + 2}` });
    } else if (people[i]) {
      const p = people[i];
      seats.push({ kind: "invite", profileId: String(p._id), name: p.fullName, avatar: p.profilePic });
    } else seats.push(fill ? { kind: "bot", level } : { kind: "open" });
  }
  return seats;
};

/** What a new game needs to know: who plays, how strong the computer is, how long. */
const NewGame = ({ game, mode: first, me, busy, offline, onStart, onClose }) => {
  const count = SEAT_COUNT[game.key];
  const [last] = useState(() => readLast(game.key));
  const [mode, setMode] = useState(first);
  const [level, setLevel] = useState(LEVEL_NAMES[last.level] ? last.level : "medium");
  const [rounds, setRounds] = useState(ROUND_CHOICES.includes(last.rounds) ? last.rounds : ROUND_CHOICES[0]);
  const [friends, setFriends] = useState(() => Array.from({ length: count - 1 }, () => ({ bot: false, name: "" })));
  const [people, setPeople] = useState([]);
  const [fill, setFill] = useState(false);
  const search = useConnectSearch(me, mode === "online");

  const nobody = mode === "local" && friends.every((f) => f.bot);
  const needsPerson = mode === "online" && fill && people.length === 0;
  const blocked = busy || nobody || needsPerson || (mode === "online" && offline);
  const usesLevel = mode === "computer" || (mode === "local" && friends.some((f) => f.bot)) || (mode === "online" && fill);

  const start = () => {
    try {
      localStorage.setItem(setupKey(game.key), JSON.stringify({ level, rounds }));
    } catch (_e) {}
    onStart(mode, {
      seats: seatsFor({ mode, count, level, friends, people, fill }),
      options: game.hasRounds ? { rounds } : {},
    });
  };

  const setFriend = (index, change) => setFriends(friends.map((f, i) => (i === index ? { ...f, ...change } : f)));

  let label = "Start game";
  if (busy) label = "Setting up…";
  else if (mode === "online") {
    if (offline) label = "You're offline";
    else if (people.length === 1) label = `Invite ${firstName(people[0].fullName)}`;
    else if (people.length > 1) label = `Invite ${people.length} connects`;
    else label = needsPerson ? "Pick a connect" : "Create a link to share";
  }

  return (
    <Dialog
      title="New game"
      onClose={onClose}
      className="parlor-dialog--sheet"
      testId={`${game.key}-new-game`}
      actions={
        <Button tone="main" wide onClick={start} disabled={blocked}>
          {label}
        </Button>
      }
    >
      <div className="parlor-setup">
        <Choices label="Who you play" value={mode} onChange={setMode} options={MODES.map((m) => [m.id, m.tab])} />

        {mode === "online" && (
          <>
            <ConnectPicker search={search} picked={people} max={count - 1} onChange={setPeople} />
            <label className="parlor-switch">
              <input type="checkbox" checked={fill} onChange={(event) => setFill(event.target.checked)} />
              <span aria-hidden="true" />
              {count > 2 ? "The computer takes the empty seats" : "Play the computer if nobody is picked"}
            </label>
          </>
        )}

        {mode === "local" &&
          friends.map((friend, index) => (
            <div key={index} className="parlor-seatpick">
              <input
                className="parlor-field"
                value={friend.bot ? "" : friend.name}
                disabled={friend.bot}
                maxLength={40}
                onChange={(event) => setFriend(index, { name: event.target.value })}
                placeholder={friend.bot ? "Computer" : `Player ${index + 2}`}
                aria-label={`Name of player ${index + 2}`}
              />
              <label className="parlor-switch">
                <input type="checkbox" checked={friend.bot} onChange={(event) => setFriend(index, { bot: event.target.checked })} />
                <span aria-hidden="true" />
                Computer
              </label>
            </div>
          ))}

        {usesLevel && (
          <>
            <h3>Computer level</h3>
            <Levels level={level} onChange={setLevel} names={LEVEL_NAMES} texts={LEVEL_TEXT[game.key]} />
          </>
        )}

        {game.hasRounds && (
          <>
            <h3>Rounds</h3>
            <Choices label="Rounds" value={rounds} onChange={setRounds} options={ROUND_CHOICES.map((n) => [n, `${n} rounds`])} />
          </>
        )}
      </div>
    </Dialog>
  );
};

export default NewGame;
