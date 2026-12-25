import React from "react";
import { Avatar } from "./PlayerBar";

/** The player's connects, with a search. `picked` is the chosen person's id. */
const ConnectPicker = ({ search, picked, onPick, action = "Invite" }) => {
  const query = search.query.trim();
  const people = query.length >= 2 ? search.results : search.list;
  return (
    <div className="chess-people">
      <label className="chess-search">
        <i className="fas fa-search" aria-hidden="true" />
        <input
          type="search"
          value={search.query}
          onChange={(event) => search.onChange(event.target.value)}
          placeholder="Search people"
          aria-label="Search people"
          autoComplete="off"
        />
      </label>
      <div className="chess-people__list">
        {search.loading && <p className="chess-people__note">Searching…</p>}
        {!search.loading && people.length === 0 && (
          <p className="chess-people__note">{query.length >= 2 ? "Nobody found" : "Search for someone to play with"}</p>
        )}
        {people.slice(0, 40).map((person) => {
          const id = String(person._id);
          const chosen = id === String(picked || "");
          return (
            <button
              key={id}
              type="button"
              className={`chess-person ${chosen ? "is-picked" : ""}`}
              aria-pressed={chosen}
              onClick={() => onPick(chosen ? null : person)}
            >
              <Avatar player={{ name: person.fullName, avatar: person.profilePic }} size="sm" />
              <span className="chess-person__name">{person.fullName || "Unknown"}</span>
              <span className="chess-person__action">
                {chosen ? <i className="fas fa-check" aria-hidden="true" /> : action}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default ConnectPicker;
