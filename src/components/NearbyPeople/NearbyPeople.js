import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import api from "../../api/api";
import socket from "../../common/socket";
import config from "../../config/config.json";
import { loadSettings } from "../../services/actions/settingsActions";
import { isCallBusy, onCallBusyChange } from "../../utils/callSession";
import { sizedImage } from "../../utils/imageUrl";
import { PROFILE_IMG_REFERRER_POLICY, sanitizeProfileImageUrl } from "../../utils/profileImage";
import { getProfilePath } from "../../utils/profilePath";
import { showErrorToast, showInfoToast, showSuccessToast } from "../../utils/toastUtils";
import { VerifiedBadge } from "../feed/OfficialBadge";
import RelationshipPickerModal from "../RelationshipPickerModal";
import {
  INTRO_DELAY_MS,
  NEARBY_EVENT,
  NEARBY_SETTINGS_URL,
  REPORT_EVERY_MS,
  REPORT_MIN_GAP_MS,
  askForLocation,
  canLocateQuietly,
  cleanPerson,
  confirmSeen,
  fetchMode,
  isIntroSnoozed,
  modeOf,
  reportHere,
  saveMode,
  snoozeIntro,
} from "../../nearby/nearbyPeople";
import "./NearbyPeople.css";

const isVisible = () => typeof document === "undefined" || document.visibilityState === "visible";

// The "enable notifications" banner uses the same spot at the bottom of the page.
const OTHER_BANNER = ".enable-push-banner";
const BANNER_GAP_PX = 10;
const otherBanner = () => (typeof document === "undefined" ? null : document.querySelector(OTHER_BANNER));
// How often the question looks again while another banner is in its place.
const INTRO_RETRY_MS = 15 * 1000;

/**
 * People nearby, for the whole signed-in site:
 *  - never chosen: asks once, after a while, whether to turn it on;
 *  - on: tells the server where this browser is while the tab is open and
 *    shows "<name> is nearby" when someone new on Connect is close.
 * See src/nearby/nearbyPeople.js for what is sent and what is not.
 */
const NearbyPeople = ({ myId }) => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const settings = useSelector((state) => state.setting);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const mode = modeOf(settings?.nearbyPeople);

  // The person on screen.
  const [person, setPerson] = useState(null);
  const personRef = useRef(null);
  personRef.current = person;
  const [intro, setIntro] = useState(false);
  const introRef = useRef(false);
  introRef.current = intro;
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState(false);
  const [sending, setSending] = useState(false);
  // Shown in this session already; the server confirmation may still be on its way.
  const shownRef = useRef(new Set());

  // Another account was switched to: nothing of the previous one stays up.
  useEffect(() => {
    setPerson(null);
    setIntro(false);
    setPicking(false);
    shownRef.current = new Set();
  }, [myId]);

  const offer = useCallback((raw) => {
    const next = cleanPerson(raw);
    if (!next || next._id === String(myId)) return;
    if (shownRef.current.has(next._id)) return;
    // Busy or not looking: left unconfirmed, so the server offers them again.
    if (personRef.current || introRef.current || isCallBusy() || !isVisible()) return;
    shownRef.current.add(next._id);
    setPerson(next);
    confirmSeen(next._id);
  }, [myId]);
  const offerRef = useRef(offer);
  offerRef.current = offer;

  // A call started: the popups get out of the way.
  useEffect(
    () =>
      onCallBusyChange((busy) => {
        if (!busy) return;
        setPerson(null);
        setPicking(false);
        if (introRef.current) setIntro(false);
      }),
    [],
  );

  // On: report where this browser is while the tab is in front.
  useEffect(() => {
    if (mode !== "on" || !myId) return undefined;
    let stopped = false;
    let running = false;
    let lastReport = 0;

    const report = async () => {
      if (stopped || running || !isVisible()) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      if (Date.now() - lastReport < REPORT_MIN_GAP_MS) return;
      running = true;
      try {
        if (!(await canLocateQuietly())) return;
        const position = await askForLocation();
        if (stopped || position.error) return;
        lastReport = Date.now();
        const answer = await reportHere(position);
        if (!stopped && answer.person) offerRef.current(answer.person);
      } catch {
        /* offline or the server is busy: the next round tries again */
      } finally {
        running = false;
      }
    };

    report();
    const timer = setInterval(report, REPORT_EVERY_MS);
    const onVisible = () => {
      if (isVisible()) report();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [mode, myId]);

  // On: the other person came near and the server says so at once.
  useEffect(() => {
    if (mode !== "on" || !myId) return undefined;
    const onPerson = (payload = {}) => offerRef.current(payload.person);
    socket.on(NEARBY_EVENT, onPerson);
    return () => socket.off(NEARBY_EVENT, onPerson);
  }, [mode, myId]);

  // Turned off (here or on another device): nothing stays on screen.
  useEffect(() => {
    if (mode === "off") {
      setPerson(null);
      setPicking(false);
    }
    if (mode && mode !== "ask") setIntro(false);
  }, [mode]);

  // Never chosen: ask once the person has settled in.
  useEffect(() => {
    if (mode !== "ask" || !myId || isIntroSnoozed(myId)) return undefined;
    if (typeof navigator === "undefined" || !navigator.geolocation) return undefined;
    let cancelled = false;
    let timer = null;
    const ask = async () => {
      if (cancelled || !isVisible() || isCallBusy() || personRef.current) return;
      // One question at a time: wait until the other banner is answered.
      if (otherBanner()) {
        timer = setTimeout(ask, INTRO_RETRY_MS);
        return;
      }
      try {
        // The settings on screen can be a minute old.
        if ((await fetchMode()) !== "ask") return;
      } catch {
        return;
      }
      if (!cancelled && isVisible() && !isCallBusy() && !otherBanner()) setIntro(true);
    };
    timer = setTimeout(ask, INTRO_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mode, myId]);

  // Another banner is at the bottom of the page: the card sits above it, not on it.
  const showing = Boolean(person || intro);
  const [bottom, setBottom] = useState(null);
  useEffect(() => {
    if (!showing) {
      setBottom(null);
      return undefined;
    }
    const measure = () => {
      const banner = otherBanner();
      const top = banner ? banner.getBoundingClientRect().top : 0;
      const next = banner && top > 0 ? Math.round(window.innerHeight - top + BANNER_GAP_PX) : null;
      setBottom((current) => (current === next ? current : next));
    };
    measure();
    const timer = setInterval(measure, 500);
    window.addEventListener("resize", measure);
    return () => {
      clearInterval(timer);
      window.removeEventListener("resize", measure);
    };
  }, [showing]);

  const closeIntro = useCallback(() => {
    snoozeIntro(myId);
    setIntro(false);
  }, [myId]);

  const answerIntro = useCallback(async (turnOn) => {
    if (saving) return;
    setSaving(true);
    try {
      // The browser's own permission question comes first, straight after the click.
      const position = turnOn ? await askForLocation() : null;
      const saved = await saveMode(turnOn ? "on" : "off");
      dispatch(loadSettings({ ...settingsRef.current, nearbyPeople: saved }));
      setIntro(false);
      if (!turnOn) return;
      if (position?.error?.code === 1) {
        showInfoToast(
          "People nearby is on. This browser is not allowed to use your location yet: allow it for Connect to use it here.",
          { toastId: "nearby-location-blocked" },
        );
      } else {
        showSuccessToast("People nearby is on", { toastId: "nearby-on" });
      }
    } catch (error) {
      showErrorToast(error?.response?.data?.message || "That didn't save. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }, [dispatch, saving]);

  const closePerson = useCallback(() => {
    setPerson(null);
    setPicking(false);
  }, []);

  const viewProfile = useCallback(() => {
    const current = personRef.current;
    if (!current) return;
    closePerson();
    navigate(getProfilePath(current._id, "", current.username));
  }, [closePerson, navigate]);

  const openSettings = useCallback(() => {
    closePerson();
    navigate(NEARBY_SETTINGS_URL);
  }, [closePerson, navigate]);

  const sendRequest = useCallback(async (relationTypes) => {
    const current = personRef.current;
    if (!current || sending) return;
    setSending(true);
    try {
      const { data } = await api.post("/connects/sendRequest/", { profile: current._id, relationTypes });
      window.dispatchEvent(new Event("connect-request-updated"));
      showSuccessToast(
        data?.alreadyConnect ? `You and ${current.fullName} are connects` : `Connect request sent to ${current.fullName}`,
      );
      closePerson();
    } catch (error) {
      showErrorToast(error?.response?.data?.message || "Could not send the connect request");
    } finally {
      setSending(false);
    }
  }, [closePerson, sending]);

  // Escape closes whichever card is up (the relationship picker has its own Cancel).
  useEffect(() => {
    if ((!person && !intro) || picking) return undefined;
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      if (introRef.current) closeIntro();
      else closePerson();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [person, intro, picking, closeIntro, closePerson]);

  if (typeof document === "undefined" || (!person && !intro)) return null;

  const fallbackPic = config?.defaultProfile;
  const pic = person
    ? sizedImage(sanitizeProfileImageUrl(person.profilePic), 96) || fallbackPic
    : null;
  const detail = person
    ? person.mutualConnects > 0
      ? `${person.mutualConnects} ${person.mutualConnects === 1 ? "connect" : "connects"} in common`
      : person.username
        ? `@${person.username}`
        : ""
    : "";

  return createPortal(
    <>
      <div className="nearby-layer" style={bottom ? { bottom: `${bottom}px` } : undefined}>
        {intro ? (
          <div className="nearby-card" role="dialog" aria-labelledby="nearby-intro-title" aria-describedby="nearby-intro-text">
            <button type="button" className="nearby-close" onClick={closeIntro} aria-label="Close">
              <i className="fas fa-times" aria-hidden="true" />
            </button>
            <div className="nearby-head">
              <span className="nearby-icon" aria-hidden="true">
                <i className="fas fa-map-marker-alt" />
              </span>
              <div className="nearby-text">
                <p className="nearby-name" id="nearby-intro-title">Meet people near you</p>
                <p className="nearby-desc" id="nearby-intro-text">
                  Connect can tell you when someone new on Connect is close by, and tell them
                  about you. It uses your location while Connect is open. Nobody sees where
                  you are, only that you are nearby.
                </p>
              </div>
            </div>
            <div className="nearby-actions">
              <button type="button" className="nearby-btn" disabled={saving} onClick={() => answerIntro(false)}>
                No thanks
              </button>
              <button type="button" className="nearby-btn is-main" disabled={saving} onClick={() => answerIntro(true)}>
                {saving ? "Turning on…" : "Turn on"}
              </button>
            </div>
          </div>
        ) : null}

        {person && !intro && !picking ? (
          <div className="nearby-card" role="dialog" aria-live="polite" aria-labelledby="nearby-person-name">
            <button type="button" className="nearby-close" onClick={closePerson} aria-label="Close">
              <i className="fas fa-times" aria-hidden="true" />
            </button>
            <p className="nearby-eyebrow">
              <i className="fas fa-map-marker-alt" aria-hidden="true" /> New on Connect, near you
            </p>
            <div className="nearby-head">
              <button type="button" className="nearby-avatar-btn" onClick={viewProfile} aria-label={`View ${person.fullName}'s profile`}>
                <img
                  className="nearby-avatar"
                  src={pic}
                  alt=""
                  decoding="async"
                  referrerPolicy={PROFILE_IMG_REFERRER_POLICY}
                  onError={(event) => {
                    if (fallbackPic && !event.currentTarget.src.endsWith(fallbackPic)) {
                      event.currentTarget.src = fallbackPic;
                    }
                  }}
                />
              </button>
              <div className="nearby-text">
                <p className="nearby-name" id="nearby-person-name">
                  <span className="nearby-name-text">{person.fullName}</span>
                  {person.isVerified ? <VerifiedBadge /> : null}
                </p>
                {detail ? <p className="nearby-detail">{detail}</p> : null}
                {person.bio ? <p className="nearby-bio">{person.bio}</p> : null}
              </div>
            </div>
            <div className="nearby-actions">
              <button type="button" className="nearby-btn" onClick={viewProfile}>
                View profile
              </button>
              <button type="button" className="nearby-btn is-main" onClick={() => setPicking(true)}>
                <i className="fas fa-user-plus" aria-hidden="true" /> Connect
              </button>
            </div>
            <button type="button" className="nearby-settings" onClick={openSettings}>
              People nearby settings
            </button>
          </div>
        ) : null}
      </div>

      {person && picking ? (
        <div className="nearby-picker">
          <RelationshipPickerModal
            open
            loading={sending}
            onClose={() => setPicking(false)}
            onSubmit={sendRequest}
          />
        </div>
      ) : null}
    </>,
    document.body,
  );
};

export default NearbyPeople;
