import React from "react";
import { COLORS, PLAYER_LETTERS } from "../constants/gameConstants";
import { LevelPicker } from "./LevelPicker";

export const PlayerSelectionModal = ({
  show,
  selectedPlayerCount,
  onlineMode,
  playWithComputer,
  connectSearchQuery,
  loadingSearch,
  searchResults,
  connectList,
  selectedConnects,
  invitedStatusByConnectId,
  players,
  myProfile,
  joinedGames,
  inviteCopied,
  incomingInvite,
  socketRef,
  onPlayerCountChange,
  onOnlineModeToggle,
  onPlayWithComputerToggle,
  onConnectSearchChange,
  onConnectSelect,
  onInviteConnect,
  onAssignConnectOffline,
  onGetNextOpenSlot,
  onGetInvitedNameForSlot,
  onOpenPlayerEditor,
  onCopyInviteLink,
  onPlaySound,
  onCancel,
  onConfirmPlayerCount,
  onJoinGame,
  onDeleteLiveGame,
  level,
  onLevelChange,
  freeSeats = "computer",
  onFreeSeatsChange,
}) => {
  if (!show) return null;

  const getNextOpenSlot =
    onGetNextOpenSlot ||
    (() => {
      const max = Math.max(2, Math.min(4, selectedPlayerCount));
      for (let i = 1; i < max; i++) {
        const p = players[i];
        if (!p) return i;
        if (!p.profileId && !p.isBot) return i;
      }
      return null;
    });

  const getInvitedNameForSlot = onGetInvitedNameForSlot || (() => null);

  const maxConnectSlots = Math.max(0, selectedPlayerCount - 1);
  const connectProgressPct =
    maxConnectSlots > 0
      ? Math.min(
          100,
          Math.round((selectedConnects.length / maxConnectSlots) * 100),
        )
      : 0;

  const visibleConnects = connectSearchQuery ? searchResults : connectList;

  // Online: who takes the seats nobody was invited to.
  const hasFreeSeats = onlineMode && selectedConnects.length < maxConnectSlots;
  const usesLevel = playWithComputer || (hasFreeSeats && freeSeats === "computer");

  const click =
    (fn) =>
    (...args) => {
      onPlaySound("buttonClick");
      fn && fn(...args);
    };

  return (
    <div
      className="ludo-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ludo-select-title"
    >
      <div className="ludo-modal ludo-modal--player-select">
        <button
          type="button"
          className="ludo-modal__close"
          onClick={onCancel}
          aria-label="Close"
        >
          <span aria-hidden="true">&times;</span>
        </button>

        <div className="ludo-modal__header">
          <div className="ludo-modal__icon" aria-hidden="true">
            🎲
          </div>
          <div id="ludo-select-title" className="ludo-modal__title">
            Start New Game
          </div>
          <div className="ludo-modal__subtitle">
            Set up your players and game mode to begin
          </div>
        </div>

        <div className="ludo-modal__body">
          <section className="ludo-modal__section">
            <div className="ludo-section-title">Number of Players</div>
            <div className="ludo-choice-grid">
              {[2, 3, 4].map((count) => {
                const active = selectedPlayerCount === count;
                return (
                  <button
                    key={count}
                    type="button"
                    className={`ludo-choice ${active ? "ludo-choice--active" : ""}`}
                    onClick={click(() => onPlayerCountChange(count))}
                    aria-pressed={active}
                  >
                    {active && (
                      <span className="ludo-choice__check" aria-hidden="true">
                        <i className="fas fa-check" aria-hidden="true" />
                      </span>
                    )}
                    <div className="ludo-choice__dots">
                      {(count === 2
                        ? [0, 3]
                        : count === 3
                          ? [0, 1, 2]
                          : [0, 1, 3, 2]
                      ).map((idx) => (
                        <span
                          key={idx}
                          className="ludo-choice__dot"
                          style={{ background: COLORS[idx] }}
                        />
                      ))}
                    </div>
                    <div className="ludo-choice__count">{count}</div>
                    <div className="ludo-choice__label">Players</div>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="ludo-modal__section">
            <div className="ludo-section-title">Game Mode</div>
            <div className="ludo-mode-list">
              <div className="ludo-mode-row">
                <div className="ludo-mode-row__info">
                  <span className="ludo-mode-row__icon" aria-hidden="true">
                    🤖
                  </span>
                  <div>
                    <div className="ludo-mode-row__title">
                      Play with Computer
                    </div>
                    <div className="ludo-mode-row__desc">
                      Easy, medium or hard. They take the empty seats
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={playWithComputer}
                  aria-label="Toggle play with computer"
                  className={`ludo-switch ${playWithComputer ? "ludo-switch--on" : ""}`}
                  onClick={click(onPlayWithComputerToggle)}
                >
                  <span className="ludo-switch__thumb" />
                </button>
              </div>

              <div className="ludo-mode-row">
                <div className="ludo-mode-row__info">
                  <span className="ludo-mode-row__icon" aria-hidden="true">
                    🌐
                  </span>
                  <div>
                    <div className="ludo-mode-row__title">
                      Play Online with Connects
                    </div>
                    <div className="ludo-mode-row__desc">
                      Invite connects or share a room ID
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={onlineMode}
                  aria-label="Toggle online mode"
                  className={`ludo-switch ${onlineMode ? "ludo-switch--on" : ""}`}
                  onClick={onOnlineModeToggle}
                  disabled={playWithComputer}
                >
                  <span className="ludo-switch__thumb" />
                </button>
              </div>
            </div>
          </section>

          {hasFreeSeats && (
            <section className="ludo-modal__section">
              <div className="ludo-section-title">
                {selectedConnects.length ? "Seats nobody is invited to" : "Other seats"}
              </div>
              <div className="ludo-free-seats" role="radiogroup" aria-label="Free seats">
                {[
                  ["room", "Room ID", "Friends join with the ID you share"],
                  ["computer", "Computer", "They play from the start"],
                ].map(([id, name, text]) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={freeSeats === id}
                    className={`ludo-choice ludo-level ${freeSeats === id ? "ludo-choice--active" : ""}`}
                    onClick={click(() => onFreeSeatsChange(id))}
                  >
                    <span className="ludo-level__name">{name}</span>
                    <span className="ludo-choice__label">{text}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {usesLevel && (
            <section className="ludo-modal__section">
              <div className="ludo-section-title">Computer Level</div>
              <LevelPicker level={level} onChange={click(onLevelChange)} />
            </section>
          )}

          {onlineMode && (
            <section className="ludo-modal__section">
              <div className="ludo-section-title">Invite Connects</div>

              <div className="ludo-search">
                <span aria-hidden="true" className="ludo-search__icon">
                  ⌕
                </span>
                <input
                  placeholder="Search connects by name..."
                  value={connectSearchQuery}
                  onChange={(e) => onConnectSearchChange(e.target.value)}
                  aria-label="Search connects"
                />
              </div>

              <div className="ludo-connect-list">
                {loadingSearch && (
                  <div className="ludo-empty">
                    <span className="ludo-empty__spinner" aria-hidden="true" />
                    Searching…
                  </div>
                )}
                {!loadingSearch && visibleConnects.length === 0 && (
                  <div className="ludo-empty">
                    {connectSearchQuery
                      ? "No connects match your search"
                      : "No connects to show yet"}
                  </div>
                )}
                {visibleConnects.map((f) => {
                  const key =
                    f?._id || String(f?.id) || Math.random().toString(36);
                  const isSelected = selectedConnects.some(
                    (sf) => sf._id === f._id,
                  );
                  const storedInviteStatus = invitedStatusByConnectId[f?._id];
                  const maxPlayers = Math.max(
                    2,
                    Math.min(4, selectedPlayerCount),
                  );
                  const isSeatedInCurrentGame = players
                    .slice(1, maxPlayers)
                    .some(
                      (p) =>
                        p?.profileId &&
                        String(p.profileId) === String(f?._id),
                    );
                  const inviteStatus = isSeatedInCurrentGame
                    ? storedInviteStatus
                    : undefined;
                  const isAssignedOffline =
                    !onlineMode &&
                    players
                      .slice(1, maxPlayers)
                      .some(
                        (p) =>
                          p?.profileId &&
                          String(p.profileId) === String(f?._id),
                      );
                  const canAction = onlineMode
                    ? !inviteStatus && getNextOpenSlot() != null
                    : !isAssignedOffline && getNextOpenSlot() != null;
                  const initial = (f?.fullName || "?")
                    .trim()
                    .charAt(0)
                    .toUpperCase();
                  return (
                    <div
                      key={key}
                      className={`ludo-connect ${isSelected ? "ludo-connect--selected" : ""}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => onConnectSelect(f, isSelected)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onConnectSelect(f, isSelected);
                        }
                      }}
                    >
                      <div className="ludo-connect__left">
                        <div className="ludo-connect__avatar">
                          {f?.profilePic ? (
                            <img src={f.profilePic} alt="" />
                          ) : (
                            <span className="ludo-connect__avatar-fallback">
                              {initial}
                            </span>
                          )}
                        </div>
                        <div className="ludo-connect__name">
                          {f?.fullName || "Unknown"}
                        </div>
                      </div>
                      <div className="ludo-connect__right">
                        <span
                          className={`ludo-check ${isSelected ? "ludo-check--on" : ""}`}
                          aria-hidden="true"
                        />
                        <button
                          type="button"
                          className={`ludo-btn ludo-btn--sm ${inviteStatus === "joined" ? "ludo-btn--ghost" : "ludo-btn--primary"}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onPlaySound("buttonClick");
                            onlineMode
                              ? onInviteConnect(f)
                              : onAssignConnectOffline(f);
                          }}
                          disabled={!canAction}
                        >
                          {onlineMode
                            ? inviteStatus === "joined"
                              ? "Joined ✓"
                              : inviteStatus === "invited"
                                ? "Invited"
                                : "Invite"
                            : isAssignedOffline
                              ? "Added ✓"
                              : "Add"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="ludo-progress">
                <div className="ludo-progress__label">
                  <span>Connects selected</span>
                  <span>
                    {selectedConnects.length} / {maxConnectSlots}
                  </span>
                </div>
                <div className="ludo-progress__track">
                  <div
                    className="ludo-progress__fill"
                    style={{ width: `${connectProgressPct}%` }}
                  />
                </div>
              </div>

              <div className="ludo-seat-section">
                <div className="ludo-section-title ludo-section-title--sm">
                  Seat Status
                </div>
                <div className="ludo-seat-list">
                  {Array.from({
                    length: Math.max(2, Math.min(4, selectedPlayerCount)),
                  }).map((_, i) => {
                    const seat = players[i];
                    const joined =
                      i === 0
                        ? Boolean(seat?.profileId || myProfile?._id)
                        : Boolean(seat?.profileId || seat?.isBot);
                    const name =
                      seat?.name ||
                      (i === 0
                        ? myProfile?.fullName || "You"
                        : `Seat ${i + 1}`);
                    const invitedName = !joined
                      ? getInvitedNameForSlot(i)
                      : null;
                    return (
                      <div key={`preseat-${i}`} className="ludo-seat">
                        <div className="ludo-seat__avatar">
                          {seat?.avatar ? (
                            <img src={seat.avatar} alt="" />
                          ) : (
                            <span>{PLAYER_LETTERS[i] || "P"}</span>
                          )}
                        </div>
                        <div className="ludo-seat__name">{name}</div>
                        <div
                          className={`ludo-seat__badge ${joined ? "ludo-seat__badge--joined" : "ludo-seat__badge--waiting"}`}
                        >
                          {joined
                            ? "Joined"
                            : invitedName
                              ? `Invited: ${invitedName}`
                              : freeSeats === "computer"
                                ? "Computer"
                                : "Room ID"}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          )}

          {onlineMode && joinedGames.length > 0 && (
            <section className="ludo-modal__section">
              <div className="ludo-toggle-row">
                <div className="ludo-section-title" style={{ marginBottom: 0 }}>
                  Your Active Games
                </div>
                <button
                  type="button"
                  className="ludo-btn ludo-btn--sm ludo-btn--ghost"
                  onClick={() => socketRef?.current?.emit("ludo:games:get")}
                >
                  Refresh
                </button>
              </div>
              <div
                className="ludo-seat-list"
                style={{ maxHeight: 200, overflow: "auto" }}
              >
                {joinedGames.map((game) => {
                  const gameStatus = game.lastPlayers?.gameStarted
                    ? game.lastPlayers?.winner
                      ? "Finished"
                      : "In Progress"
                    : "Waiting";
                  const isHost =
                    game?.lastPlayers?.players?.[0]?.profileId &&
                    myProfile?._id &&
                    String(game.lastPlayers.players[0].profileId) ===
                      String(myProfile._id);
                  return (
                    <div
                      key={game.gameId}
                      className="ludo-seat"
                      style={{
                        width: "100%",
                        display: "flex",
                        alignItems: "center",
                        gap: 10,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => onJoinGame(game)}
                        style={{
                          cursor: "pointer",
                          width: "100%",
                          color: "inherit",
                          background: "transparent",
                          border: 0,
                          padding: 0,
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          textAlign: "left",
                        }}
                      >
                        <div
                          className="ludo-seat__avatar"
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: 10,
                            background:
                              "linear-gradient(135deg, #2ec4b6, #3ec6ff)",
                          }}
                        >
                          <span
                            style={{
                              fontSize: 12,
                              fontWeight: 800,
                              color: "#06241f",
                            }}
                          >
                            L
                          </span>
                        </div>
                        <div
                          className="ludo-seat__name"
                          style={{ whiteSpace: "normal", flex: 1 }}
                        >
                          <div style={{ fontWeight: 700 }}>
                            Game #{game.gameId?.slice(-6) || "Unknown"}
                          </div>
                          <div className="ludo-muted">
                            {game.playerCount} Players · {gameStatus}
                          </div>
                        </div>
                        <div
                          className={`ludo-seat__badge ${game.isOnline ? "ludo-seat__badge--joined" : "ludo-seat__badge--waiting"}`}
                        >
                          {game.isOnline ? "Online" : "Offline"}
                        </div>
                      </button>
                      {isHost && onDeleteLiveGame ? (
                        <button
                          type="button"
                          className="ludo-btn ludo-btn--sm ludo-btn--ghost"
                          onClick={(e) => {
                            e.stopPropagation();
                            onPlaySound("buttonClick");
                            onDeleteLiveGame(game);
                          }}
                          style={{ color: "#ff6b6b", borderColor: "rgba(255,107,107,0.35)" }}
                        >
                          Delete
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <section className="ludo-modal__section">
            <div className="ludo-section-title">Customize Players</div>
            <div
              className="ludo-muted"
              style={{ marginTop: -6, marginBottom: 10 }}
            >
              Tap an avatar to edit its name, photo, or color.
            </div>
            <div className="ludo-players-row">
              {Array.from(
                { length: selectedPlayerCount },
                (_, index) => index,
              ).map((idx) => (
                <button
                  key={`preedit-${idx}`}
                  type="button"
                  className="ludo-player-chip"
                  style={{ background: players[idx]?.color }}
                  onClick={() => onOpenPlayerEditor(idx)}
                  title={players[idx]?.name || "Player"}
                  aria-label={`Edit ${players[idx]?.name || "player"}`}
                >
                  {players[idx]?.avatar ? (
                    <img src={players[idx].avatar} alt="" />
                  ) : (
                    <span className="ludo-player-chip__letter">
                      {PLAYER_LETTERS[idx] || "P"}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </section>

          {onCopyInviteLink && (
          <section className="ludo-modal__section ludo-modal__section--last">
            <div className="ludo-invite-card">
              <div className="ludo-invite-card__icon" aria-hidden="true">
                🔗
              </div>
              <div className="ludo-invite-card__body">
                <div className="ludo-invite-card__title">
                  Continue on another device
                </div>
                <div className="ludo-muted">
                  Copy this link and open it on your phone or another browser.
                </div>
              </div>
              <button
                type="button"
                className={`ludo-btn ludo-btn--sm ${inviteCopied ? "ludo-btn--primary" : "ludo-btn--accent"}`}
                onClick={click(onCopyInviteLink)}
              >
                {inviteCopied ? "Copied ✓" : "Copy Link"}
              </button>
            </div>
            {incomingInvite && (
              <div className="ludo-muted" style={{ marginTop: 8 }}>
                Invite detected from {incomingInvite?.name}. Start the game to
                continue on this device.
              </div>
            )}
          </section>
          )}
        </div>

        <div className="ludo-modal-actions ludo-modal-actions--sticky">
          <button
            type="button"
            className="ludo-btn ludo-btn--ghost"
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="ludo-btn ludo-btn--primary ludo-btn--lg"
            onClick={click(onConfirmPlayerCount)}
          >
            {hasFreeSeats && freeSeats === "room" ? "Create Room" : "Start Game"}
          </button>
        </div>
      </div>
    </div>
  );
};
