import React, { useCallback, useEffect, useState } from "react";
import api from "../../api/api";
import CacheSetting from "./CacheSetting";
import { SettingCard, SettingRow, SwitchRow } from "./settingUi";

const DRIVE_TIP =
  "New chat photos, files and voice notes are kept in your own Google Drive. Through Connect, only you and the person you sent them to can open them.";

export default function StorageSetting() {
  const [storage, setStorage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const refresh = useCallback(async () => {
    const { data } = await api.get("/personal-drive");
    setStorage(data);
  }, []);

  // Also when the person comes back from the Google tab.
  useEffect(() => {
    const load = () => refresh().catch(() => setMessage("Could not check Google Drive. Please try again later."));
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [refresh]);

  const run = async (action) => {
    setBusy(true);
    setMessage("");
    try {
      await action();
      await refresh();
    } catch (error) {
      setMessage(error?.response?.data?.error || "That didn't work. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const connect = async () => {
    const popup = window.open("about:blank", "_blank");
    if (!popup) {
      setMessage("Allow pop-ups to connect Google Drive.");
      return;
    }
    popup.opener = null;
    await run(async () => {
      try {
        const { data } = await api.post("/personal-drive/connect");
        popup.location.replace(data.authorizationUrl);
        setMessage("Finish in the Google tab, then come back here.");
      } catch (error) {
        popup.close();
        throw error;
      }
    });
  };

  const disconnect = () => {
    if (window.confirm("Disconnect Google Drive? Chat files kept there can no longer be opened in Connect. They stay in your Drive.")) {
      run(() => api.delete("/personal-drive"));
    }
  };

  return (
    <>
      <SettingCard id="driveCard" title="Google Drive">
        {storage?.connected ? (
          <>
            <SwitchRow
              id="driveEnabled"
              label="Keep new chat files here"
              tip={DRIVE_TIP}
              checked={storage.enabled}
              disabled={busy || (!storage.available && !storage.enabled)}
              onChange={(enabled) => run(() => api.put("/personal-drive", { enabled }))}
            />
            <SettingRow
              inputId="driveAccount"
              label={storage.email || "Connected"}
              tip="Disconnecting means chat files kept in this Drive can't be opened in Connect any more. Nothing is deleted from your Drive."
              plain
            >
              <button type="button" className="set-btn" aria-describedby="driveAccount-tip" disabled={busy} onClick={disconnect}>
                Disconnect
              </button>
            </SettingRow>
          </>
        ) : (
          <SettingRow inputId="driveConnect" label="Keep chat files here" tip={DRIVE_TIP} plain>
            {storage?.available ? (
              <button type="button" className="set-btn primary" aria-describedby="driveConnect-tip" disabled={busy} onClick={connect}>
                Connect
              </button>
            ) : (
              <span className="set-muted">{storage ? "Not available" : message ? "" : "Checking…"}</span>
            )}
          </SettingRow>
        )}
        {message ? <p className="set-message" role="status">{message}</p> : null}
      </SettingCard>
      <CacheSetting />
    </>
  );
}
