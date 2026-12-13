import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useSelector } from "react-redux";
import api from "../api/api";
import config from "../config/config.json";
import { PROFILE_IMG_REFERRER_POLICY, sanitizeProfileImageUrl } from "../utils/profileImage";
import { getPresence, usePresenceVersion } from "../utils/presence";
import { getUserFromStorage } from "../utils/storageUtils";
import { openWalkieTalkie } from "../walkie/walkieOpen";
import "./WalkieTalkiePage.css";

const nameOf = (person) =>
  person.fullName ||
  [person.user?.firstName, person.user?.surname].filter(Boolean).join(" ") ||
  person.username ||
  "Connect";

/**
 * Menu → Walkie-talkie: pick a connect to talk to. The push-to-talk panel
 * itself is mounted once in Main.js (walkie/WalkieTalkie.js).
 */
const WalkieTalkiePage = () => {
  const reduxId = useSelector((state) => state.profile?._id);
  const stored = getUserFromStorage()?.profile;
  const myId = reduxId || stored?._id || stored;
  const [people, setPeople] = useState(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [attempt, setAttempt] = useState(0);
  const presenceVersion = usePresenceVersion();

  useEffect(() => {
    if (!myId) return undefined;
    let alive = true;
    setFailed(false);
    api
      .get("/connects/getConnects", { params: { profile: myId } })
      .then((res) => {
        if (!alive) return;
        const seen = new Set([String(myId)]);
        setPeople(
          (Array.isArray(res?.data) ? res.data : []).filter((p) => {
            const id = String(p?._id || "");
            if (!id || seen.has(id)) return false;
            seen.add(id);
            return true;
          }),
        );
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [myId, attempt]);

  const isOnline = useCallback((p) => Boolean((getPresence(p._id) || p).isActive), []);

  // Online people first: they can answer right away.
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (people || [])
      .filter((p) => !q || nameOf(p).toLowerCase().includes(q))
      .sort((a, b) => Number(isOnline(b)) - Number(isOnline(a)) || nameOf(a).localeCompare(nameOf(b)));
    // presenceVersion: sort again when someone comes online.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [people, query, isOnline, presenceVersion]);

  return (
    <div className="wtp-page">
      <div className="wtp-inner">
        <h1 className="wtp-title">
          <i className="fas fa-walkie-talkie" aria-hidden="true" /> Walkie-talkie
        </h1>
        <p className="wtp-intro">
          Pick someone, then hold the button to talk and let go to listen. On the same Wi-Fi it can connect
          straight over your local network; otherwise it uses the internet.
        </p>

        {people?.length > 0 && (
          <input
            type="search"
            className="wtp-search"
            placeholder="Search your connects"
            aria-label="Search your connects"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}

        {failed ? (
          <div className="wtp-note" role="alert">
            <p>Your connects could not be loaded.</p>
            <button type="button" className="wtp-retry" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </button>
          </div>
        ) : people === null ? (
          <p className="wtp-note" role="status">
            Loading your connects…
          </p>
        ) : people.length === 0 ? (
          <div className="wtp-note">
            <p>You need a connect to talk to.</p>
            <Link to="/connects/suggestions">Find friends</Link>
          </div>
        ) : shown.length === 0 ? (
          <p className="wtp-note">No connect matches “{query.trim()}”.</p>
        ) : (
          <ul className="wtp-list">
            {shown.map((person) => {
              const name = nameOf(person);
              const online = isOnline(person);
              return (
                <li key={person._id}>
                  <button
                    type="button"
                    className="wtp-person"
                    onClick={() =>
                      openWalkieTalkie({ peerId: person._id, peerName: name, peerPic: person.profilePic })
                    }
                    aria-label={`Walkie-talkie with ${name}, ${online ? "online" : "offline"}`}
                  >
                    <span className="wtp-avatar">
                      <img
                        src={sanitizeProfileImageUrl(person.profilePic, 96) || person.profilePic || config?.defaultProfile}
                        alt=""
                        referrerPolicy={PROFILE_IMG_REFERRER_POLICY}
                        onError={(e) => {
                          if (config?.defaultProfile && e.currentTarget.src !== config.defaultProfile) {
                            e.currentTarget.src = config.defaultProfile;
                          }
                        }}
                      />
                      {online && <span className="wtp-dot" aria-hidden="true" />}
                    </span>
                    <span className="wtp-text">
                      <span className="wtp-name">{name}</span>
                      <span className="wtp-state">{online ? "Online" : "Offline"}</span>
                    </span>
                    <i className="fas fa-microphone wtp-go" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};

export default WalkieTalkiePage;
