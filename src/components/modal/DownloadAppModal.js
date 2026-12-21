import React, { useEffect, useState } from "react";
import ModalContainer from "./ModalContainer";
import axios from "axios";
import { isIosProfileUrl, openIosProfile } from "../../utils/iosProfile";
import { getServerAddress } from "../../utils/offlineUtils";

const StoreButton = ({
  href,
  label,
  icon,
  subtitle = "Get it on",
  onClick,
  primary = false,
}) => {
  const sharedStyle = {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    width: "100%",
    background: primary
      ? "linear-gradient(135deg, #06acce 0%, #057a97 100%)"
      : "linear-gradient(135deg, #111, #161d20)",
    color: "#fff",
    padding: "14px 16px",
    borderRadius: "12px",
    border: primary
      ? "1px solid rgba(255,255,255,0.18)"
      : "1px solid rgba(255,255,255,0.08)",
    textDecoration: "none",
    boxShadow: primary
      ? "0 8px 24px rgba(6,172,206,0.35)"
      : "0 8px 24px rgba(0,0,0,0.35)",
    boxSizing: "border-box",
    cursor: "pointer",
    font: "inherit",
    textAlign: "left",
  };

  const content = (
    <>
      <span
        className={icon}
        style={{ fontSize: 22, width: 24, textAlign: "center" }}
      />
      <div style={{ lineHeight: 1.2, textAlign: "left" }}>
        <div style={{ fontSize: 11, opacity: 0.85 }}>{subtitle}</div>
        <div style={{ fontWeight: 700, fontSize: 15 }}>{label}</div>
      </div>
    </>
  );

  if (onClick) {
    return (
      <button type="button" onClick={onClick} style={sharedStyle}>
        {content}
      </button>
    );
  }

  return (
    <a href={href} target="_blank" rel="noreferrer" style={sharedStyle}>
      {content}
    </a>
  );
};

const isIosDevice = () => {
  const ua = window.navigator.userAgent.toLowerCase();
  return (
    /iphone|ipad|ipod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
};

const DownloadAppModal = ({ isOpen, onClose }) => {
  const [connectData, setConnectData] = useState({
    apkUrl: "",
    ipaUrl: "",
  });
  const [loaded, setLoaded] = useState(false);
  const isIos = isIosDevice();

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const serverBase = getServerAddress();
        const res = await axios.get(`${serverBase}/api/connect`);
        if (res.status === 200) {
          setConnectData((prev) => ({
            ...prev,
            ...res.data,
          }));
        }
      } catch (_) {
        // Keep local iOS profile button even if API fails
      } finally {
        setLoaded(true);
      }
    };
    if (isOpen) fetchSettings();
  }, [isOpen]);

  const hasApk = Boolean(connectData?.apkUrl);
  const hasIpa = Boolean(connectData?.ipaUrl) && !isIosProfileUrl(connectData.ipaUrl);

  // Nothing to install on this device: close quietly instead of showing an
  // empty prompt.
  useEffect(() => {
    if (isOpen && loaded && !isIos && !hasApk) onClose?.();
  }, [isOpen, loaded, isIos, hasApk, onClose]);

  if (!loaded || (!isIos && !hasApk)) return null;

  const handleIosInstall = () => {
    // Do not use <a download> — Safari then saves to Files and skips Profile Downloaded
    openIosProfile();
  };

  return (
    <ModalContainer
      isOpen={isOpen}
      onRequestClose={onClose}
      title="Get our mobile app"
      size="sm"
      style={{
        borderRadius: "16px",
        padding: 0,
        maxHeight: "90vh",
        overflow: "auto",
      }}
    >
      <div
        style={{
          background: "linear-gradient(180deg, #12181a 0%, #0e1315 100%)",
          color: "#e7eff2",
          borderRadius: "16px",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "18px 20px",
            borderBottom: "1px solid rgba(255,255,255,0.06)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                background: "linear-gradient(135deg, #0790b0 0%, #06acce 100%)",
                display: "grid",
                placeItems: "center",
              }}
            >
              <span className="fas fa-mobile-alt" style={{ color: "#fff" }} />
            </div>
            <h3 style={{ margin: 0, fontSize: 18 }}>Get our mobile app</h3>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            style={{
              background: "transparent",
              border: "none",
              color: "#9aa4af",
              cursor: "pointer",
              fontSize: 18,
              padding: 6,
              borderRadius: 8,
            }}
          >
            <span className="fas fa-times" />
          </button>
        </div>

        <div style={{ padding: 20, display: "grid", gap: 12 }}>
          <p style={{ margin: 0, color: "#b8c1cc" }}>
            Enjoy a faster, more native experience. Enable notifications,
            seamless calling, and offline access.
          </p>

          {isIos ? (
            <StoreButton
              onClick={handleIosInstall}
              label="Install iOS App"
              subtitle="Safari only — opens Settings profile"
              icon="fab fa-apple"
              primary
            />
          ) : null}

          {hasApk && !isIos ? (
            <StoreButton
              href={connectData.apkUrl}
              label="Android App"
              subtitle="Download for"
              icon="fab fa-android"
              primary
            />
          ) : null}

          {hasApk && !isIos ? (
            <a
              href="/download-app#android-versions"
              style={{ textAlign: "center", fontSize: 13, color: "#58d8f0" }}
            >
              Choose another Android version
            </a>
          ) : null}

          {hasApk && !isIos ? (
            <a
              href="/download-app#install-help"
              style={{ textAlign: "center", fontSize: 13, color: "#58d8f0" }}
            >
              Phone shows a warning? See what to tap
            </a>
          ) : null}

          {hasIpa && isIos ? (
            <StoreButton
              href={connectData.ipaUrl}
              label="App Store"
              subtitle="Get it on"
              icon="fab fa-apple"
            />
          ) : null}

          {isIos ? (
          <p
            style={{
              margin: "4px 0 0",
              fontSize: 12,
              color: "#7c8a97",
              lineHeight: 1.45,
            }}
          >
            In Safari, tap <b style={{ color: "#b8c1cc" }}>Allow</b> when asked
            to download a configuration profile, then open{" "}
            <b style={{ color: "#b8c1cc" }}>Settings</b> —{" "}
            <b style={{ color: "#b8c1cc" }}>Profile Downloaded</b> appears at
            the top. On newer iOS:{" "}
            <b style={{ color: "#b8c1cc" }}>
              Settings → General → VPN &amp; Device Management
            </b>
            .
          </p>
          ) : null}

          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              alignItems: "center",
              marginTop: 6,
            }}
          >
            <button
              onClick={onClose}
              style={{
                background: "#057a97",
                border: "none",
                color: "#fff",
                padding: "10px 14px",
                borderRadius: 10,
                fontWeight: 600,
                cursor: "pointer",
                boxShadow: "0 6px 18px rgba(5,122,151,0.35)",
              }}
            >
              Got it
            </button>
          </div>
        </div>
      </div>
    </ModalContainer>
  );
};

export default DownloadAppModal;
