import React, { useRef, useState } from "react";
import ConnectPicker from "./ConnectPicker";
import Dialog from "./Dialog";
import { LevelPicker } from "./NewGame";
import { Avatar, shortName } from "./PlayerBar";
import { shrinkPhoto } from "../lib/photo";
import { useConnectSearch } from "../../ludo/hooks/useConnectSearch";

/** Name, photo and level of a seat this player looks after: the computer, or the second player here. */
const SeatEditor = ({ player, me, busy, levelTexts, onSave, onClose }) => {
  const [name, setName] = useState(shortName(player));
  const [avatar, setAvatar] = useState(player.avatar || "");
  const [level, setLevel] = useState(player.level || "medium");
  const [problem, setProblem] = useState("");
  const fileRef = useRef(null);
  const local = player.kind === "local";
  const search = useConnectSearch(me, local);

  const pickPhoto = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      setAvatar(await shrinkPhoto(file));
      setProblem("");
    } catch (error) {
      setProblem(error.message || "This picture can't be opened.");
    }
  };

  return (
    <Dialog
      title={local ? "Second player" : "Computer"}
      onClose={onClose}
      className="chess-dialog--sheet"
      testId="chess-seat-editor"
      actions={
        <button
          type="button"
          className="chess-btn chess-btn--main chess-btn--wide"
          disabled={busy}
          onClick={() => {
            const typed = name.trim();
            onSave({
              // Only a new name: the computer's own follows its level.
              ...(typed && typed !== shortName(player) ? { name: typed } : {}),
              avatar: avatar || null,
              ...(local ? {} : { level }),
            });
          }}
        >
          Save
        </button>
      }
    >
      <div className="chess-editor">
        <Avatar player={{ ...player, name, avatar }} size="lg" />
        <div className="chess-editor__fields">
          <input
            className="chess-field"
            value={name}
            maxLength={40}
            onChange={(event) => setName(event.target.value)}
            placeholder="Name"
            aria-label="Player name"
          />
          <div className="chess-editor__photo">
            <input ref={fileRef} type="file" accept="image/*" onChange={pickPhoto} hidden aria-label="Photo" />
            <button type="button" className="chess-btn chess-btn--small" onClick={() => fileRef.current?.click()}>
              Choose photo
            </button>
            {avatar && (
              <button type="button" className="chess-btn chess-btn--small chess-btn--quiet" onClick={() => setAvatar("")}>
                Remove
              </button>
            )}
          </div>
          {problem && <p className="chess-problem">{problem}</p>}
        </div>
      </div>
      {local ? (
        <ConnectPicker
          search={search}
          action="Use"
          onPick={(person) => {
            if (!person) return;
            setName(person.fullName || "");
            setAvatar(person.profilePic || "");
          }}
        />
      ) : (
        <LevelPicker level={level} onChange={setLevel} texts={levelTexts} />
      )}
    </Dialog>
  );
};

export default SeatEditor;
