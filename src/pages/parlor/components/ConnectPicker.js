import React from "react";
import { Avatar } from "./parts";

/** The player's connects with a search. `picked` are the chosen people, at most `max`. */
const ConnectPicker = ({ search, picked, max, onChange }) => {
  const query = search.query.trim();
  const people = query.length >= 2 ? search.results : search.list;
  const ids = picked.map((p) => String(p._id));
  const toggle = (person) => {
    if (ids.includes(String(person._id))) onChange(picked.filter((p) => String(p._id) !== String(person._id)));
    else onChange(max === 1 ? [person] : picked.concat([person]).slice(0, max));
  };
  return (
    <div className="parlor-people">
      <label className="parlor-search">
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
      <div className="parlor-people__list">
        {search.loading && <p>Searching…</p>}
        {!search.loading && people.length === 0 && <p>{query.length >= 2 ? "Nobody found" : "Search for someone to play with"}</p>}
        {people.slice(0, 40).map((person) => {
          const chosen = ids.includes(String(person._id));
          return (
            <button key={person._id} type="button" aria-pressed={chosen} onClick={() => toggle(person)}>
              <Avatar player={{ name: person.fullName, avatar: person.profilePic }} size="sm" />
              <span>{person.fullName || "Unknown"}</span>
              <em>{chosen ? <i className="fas fa-check" aria-hidden="true" /> : "Invite"}</em>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default ConnectPicker;
