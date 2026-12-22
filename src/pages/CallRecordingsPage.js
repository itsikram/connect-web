import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import api from "../api/api";
import { recordingFileName, recordingStore } from "../callRecording/recordingStore";
import { formatCallDuration } from "../components/CallScreen/CallScreen";
import { chatUploadForm } from "../utils/privateChatFiles";
import { enqueueDownload } from "../utils/downloadQueue";
import { fetchChatListCached } from "../utils/requestCache";
import { showErrorToast, showSuccessToast } from "../utils/toastUtils";
import config from "../config/config.json";
import "./CallRecordingsPage.css";

/*
 * Call recordings made in this browser (see callRecording/). They are kept
 * here only; sending one to a chat uploads that copy like any chat file.
 */

// The chat upload limit (server services/personalDrive.js CHAT_LIMIT).
export const CHAT_FILE_LIMIT = 25 * 1024 * 1024;

export const formatBytes = (bytes) => {
  const n = Number(bytes) || 0;
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
};

const formatWhen = (ts) => {
  try {
    return new Date(ts).toLocaleString(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
};

const SendPicker = ({ recording, myId, onClose, onSent }) => {
  const [people, setPeople] = useState([]);
  const [query, setQuery] = useState("");
  const [sendingTo, setSendingTo] = useState(null);

  useEffect(() => {
    let alive = true;
    fetchChatListCached(myId, { ttlMs: 30000 })
      .then((list) => {
        if (!alive || !Array.isArray(list)) return;
        setPeople(
          list
            .map((row) => row?.person)
            .filter((p) => p?._id && String(p._id) !== String(myId))
            .map((p) => ({ id: String(p._id), name: p.fullName || p.username || "Connect", pic: p.profilePic })),
        );
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [myId]);

  const list = useMemo(() => {
    const all = [...people];
    // The person in the call first.
    if (recording.peerId && !all.some((p) => p.id === recording.peerId)) {
      all.unshift({ id: recording.peerId, name: recording.peerName || "Connect", pic: recording.peerPic });
    } else {
      all.sort((a, b) => (a.id === recording.peerId ? -1 : b.id === recording.peerId ? 1 : 0));
    }
    const q = query.trim().toLowerCase();
    return q ? all.filter((p) => p.name.toLowerCase().includes(q)) : all;
  }, [people, query, recording]);

  const send = async (person) => {
    if (sendingTo) return;
    setSendingTo(person.id);
    try {
      const blob = await recordingStore().blob(recording.id);
      if (!blob) throw new Error("The recording is gone");
      const file = new File([blob], recordingFileName(recording), { type: blob.type });
      const upload = await api.post("/upload/chat/file", chatUploadForm(file, person.id), {
        headers: { "Content-Type": "multipart/form-data" },
      });
      const attachment = upload?.data?.secure_url;
      if (!attachment) throw new Error("Upload failed");
      await api.post("/message/send", {
        room: [String(myId), person.id].sort().join("_"),
        senderId: myId,
        receiverId: person.id,
        message: "",
        attachment,
        parent: false,
      });
      showSuccessToast(`Sent to ${person.name}`, { link: `/message/${person.id}` });
      onSent();
    } catch (error) {
      showErrorToast(error?.response?.data?.error || error?.response?.data?.message || "Couldn't send the recording.");
      setSendingTo(null);
    }
  };

  return (
    <div className="crl-sheet-backdrop" onClick={onClose}>
      <div className="crl-sheet" role="dialog" aria-modal="true" aria-label="Send to a chat" onClick={(e) => e.stopPropagation()}>
        <div className="crl-sheet-head">
          <h2>Send to a chat</h2>
          <button type="button" className="crl-icon-btn" onClick={onClose} aria-label="Close">
            <i className="fas fa-times" aria-hidden="true" />
          </button>
        </div>
        <input
          className="crl-search"
          type="search"
          placeholder="Search people"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search people"
        />
        <ul className="crl-people">
          {list.map((person) => (
            <li key={person.id}>
              <button type="button" className="crl-person" onClick={() => send(person)} disabled={!!sendingTo}>
                <img src={person.pic || config.defaultProfile} alt="" onError={(e) => { e.currentTarget.src = config.defaultProfile; }} />
                <span>{person.name}</span>
                {sendingTo === person.id ? <span className="crl-sending">Sending…</span> : null}
              </button>
            </li>
          ))}
          {!list.length ? <li className="crl-empty-line">No one found</li> : null}
        </ul>
      </div>
    </div>
  );
};

const CallRecordingsPage = () => {
  const myId = useSelector((state) => state.profile?._id);
  const [items, setItems] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [playUrl, setPlayUrl] = useState(null);
  const [sendFor, setSendFor] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const urlRef = useRef(null);

  const load = useCallback(async () => {
    if (!myId) return;
    try {
      const store = recordingStore();
      await store.recoverInterrupted(String(myId), []);
      setItems(await store.list(String(myId)));
    } catch (error) {
      console.warn("Call recordings: list failed", error);
      setItems([]);
    }
  }, [myId]);

  useEffect(() => {
    load();
  }, [load]);

  const closePlayer = () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
    setPlayUrl(null);
    setOpenId(null);
  };
  useEffect(() => () => urlRef.current && URL.revokeObjectURL(urlRef.current), []);

  const play = async (item) => {
    if (openId === item.id) {
      closePlayer();
      return;
    }
    closePlayer();
    const blob = await recordingStore().blob(item.id);
    if (!blob) return;
    urlRef.current = URL.createObjectURL(blob);
    setPlayUrl(urlRef.current);
    setOpenId(item.id);
  };

  const download = (item) =>
    enqueueDownload(`call-recording-${item.id}`, async () => {
      const blob = await recordingStore().blob(item.id);
      if (!blob) throw new Error("The recording is gone");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = recordingFileName(item);
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }).catch((error) => showErrorToast(error?.message || "Download failed"));

  const remove = async (item) => {
    setConfirmDelete(null);
    if (openId === item.id) closePlayer();
    try {
      await recordingStore().remove(item.id);
      setItems((list) => (list || []).filter((x) => x.id !== item.id));
    } catch {
      showErrorToast("Couldn't delete the recording.");
    }
  };

  const total = (items || []).reduce((sum, item) => sum + (item.bytes || 0), 0);

  return (
    <div className="crl-page">
      <header className="crl-header">
        <h1>Call recordings</h1>
        <p>
          Recordings you made of calls. They are kept on this device only.
          {items && items.length ? ` ${items.length} · ${formatBytes(total)}` : ""}
        </p>
      </header>

      {items === null ? <div className="crl-empty">Loading…</div> : null}
      {items && !items.length ? (
        <div className="crl-empty">
          <i className="fas fa-phone-record" aria-hidden="true" />
          <h2>No recordings yet</h2>
          <p>In a call, tap Record. The other person is asked first, and both of you see a badge while it records.</p>
        </div>
      ) : null}

      <ul className="crl-list">
        {(items || []).map((item) => {
          const open = openId === item.id;
          const tooBig = (item.bytes || 0) > CHAT_FILE_LIMIT;
          return (
            <li key={item.id} className={`crl-item${open ? " is-open" : ""}`}>
              <div className="crl-row">
                <button type="button" className="crl-main" onClick={() => play(item)} aria-expanded={open}>
                  <span className="crl-thumb">
                    <img src={item.peerPic || config.defaultProfile} alt="" onError={(e) => { e.currentTarget.src = config.defaultProfile; }} />
                    <i className={`fas ${item.kind === "video" ? "fa-video" : "fa-phone"}`} aria-hidden="true" />
                  </span>
                  <span className="crl-text">
                    <strong>{item.peerName || "Call"}</strong>
                    <small>
                      {formatWhen(item.startedAt)} · {formatCallDuration((item.durationMs || 0) / 1000)} · {formatBytes(item.bytes)}
                      {item.recovered ? " · ended early" : ""}
                    </small>
                  </span>
                  <i className={`fas ${open ? "fa-chevron-up" : "fa-play"} crl-play`} aria-hidden="true" />
                </button>
              </div>
              {open && playUrl ? (
                <div className="crl-player">
                  {item.kind === "video" ? (
                    // eslint-disable-next-line jsx-a11y/media-has-caption
                    <video src={playUrl} controls autoPlay playsInline />
                  ) : (
                    // eslint-disable-next-line jsx-a11y/media-has-caption
                    <audio src={playUrl} controls autoPlay />
                  )}
                </div>
              ) : null}
              <div className="crl-actions">
                <button
                  type="button"
                  onClick={() => (tooBig ? showErrorToast("Too big to send in a chat (25 MB at most). Download it instead.") : setSendFor(item))}
                  aria-disabled={tooBig}
                >
                  <i className="fas fa-share" aria-hidden="true" /> Send
                </button>
                <button type="button" onClick={() => download(item)}>
                  <i className="fas fa-download" aria-hidden="true" /> Download
                </button>
                <button type="button" className="is-danger" onClick={() => setConfirmDelete(item)}>
                  <i className="fas fa-trash" aria-hidden="true" /> Delete
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      {sendFor ? (
        <SendPicker recording={sendFor} myId={myId} onClose={() => setSendFor(null)} onSent={() => setSendFor(null)} />
      ) : null}

      {confirmDelete ? (
        <div className="crl-sheet-backdrop" onClick={() => setConfirmDelete(null)}>
          <div className="crl-confirm" role="alertdialog" aria-modal="true" aria-labelledby="crl-del-title" onClick={(e) => e.stopPropagation()}>
            <h2 id="crl-del-title">Delete this recording?</h2>
            <p>The call with {confirmDelete.peerName || "them"} on {formatWhen(confirmDelete.startedAt)} is deleted from this device. This can't be undone.</p>
            <div className="crl-confirm-actions">
              <button type="button" onClick={() => setConfirmDelete(null)}>Cancel</button>
              <button type="button" className="is-danger" onClick={() => remove(confirmDelete)}>Delete</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default CallRecordingsPage;
