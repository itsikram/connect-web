import React, { useEffect, useState } from "react";
import "./PlayerArtwork.css";

/**
 * Cover art for the media player's audio mode. It covers the <video>, which
 * keeps playing underneath so switching modes never interrupts the track.
 */
const PlayerArtwork = ({ thumbnail, loading = false }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [thumbnail]);
  const src = thumbnail && !failed ? thumbnail : "";

  return (
    <div className="player-artwork" data-testid="player-artwork" aria-hidden="true">
      {src ? <img className="player-artwork-backdrop" src={src} alt="" /> : null}
      <div className="player-artwork-sleeve">
        {src ? (
          <img src={src} alt="" onError={() => setFailed(true)} />
        ) : (
          <i className="fas fa-music" />
        )}
        {loading ? (
          <span className="player-artwork-loading">
            <i className="fas fa-circle-notch fa-spin" />
          </span>
        ) : null}
      </div>
    </div>
  );
};

export default PlayerArtwork;
