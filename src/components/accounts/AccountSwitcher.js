import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../../hooks/useAuth";
import { useAccounts } from "../../hooks/useAccounts";
import { MAX_ACCOUNTS, activeUserId, findAccount } from "../../utils/accountVault";
import { takeSwitchNotice } from "../../utils/accountNotice";
import { isCallBusy } from "../../utils/callSession";
import { showErrorToast, showInfoToast } from "../../utils/toastUtils";
import {
  refreshAccountSummaries,
  registerAccountsForPush,
  renewAccounts,
} from "../../services/accountSessions";
import webNotificationService from "../../services/webNotificationService";
import AccountRow, { AccountAvatar, accountName } from "./AccountRow";
import { ADD_ACCOUNT_PATH, useOpenAccount } from "./useOpenAccount";
import "./accounts.css";

const OPEN_EVENT = "openAccountSwitcher";
// The page's own requests go first.
const SYNC_DELAY_MS = 6000;
const SUMMARY_ON_RETURN_MS = 2 * 60 * 1000;

export const openAccountSwitcher = () => window.dispatchEvent(new Event(OPEN_EVENT));

const AddAccountButton = ({ canAdd, onDone, className }) => {
  const navigate = useNavigate();
  return (
    <>
      <button
        type="button"
        className={className}
        disabled={!canAdd}
        onClick={() => {
          onDone?.();
          navigate(ADD_ACCOUNT_PATH);
        }}
        data-speak="Add another account"
        data-speak-bn="আরেকটি অ্যাকাউন্ট যোগ করুন"
      >
        <span className="acc-add-icon" aria-hidden="true">
          <i className="fas fa-plus" />
        </span>
        Add another account
      </button>
      {!canAdd && (
        <p className="acc-note">
          You can stay logged in to {MAX_ACCOUNTS} accounts. Log out of one to add another.
        </p>
      )}
    </>
  );
};

/** The other accounts inside the header's profile menu. */
export const HeaderAccounts = ({ onDone }) => {
  const { others, canAdd } = useAccounts();
  const openAccount = useOpenAccount();

  useEffect(() => {
    refreshAccountSummaries();
  }, []);

  return (
    <div className="acc-header" role="group" aria-label="Accounts">
      {others.length > 0 && (
        <ul className="acc-list">
          {others.map((account) => (
            <AccountRow
              key={account.userId}
              account={account}
              onSelect={(picked) => {
                onDone?.();
                openAccount(picked);
              }}
            />
          ))}
        </ul>
      )}
      <AddAccountButton canAdd={canAdd} onDone={onDone} className="sh-row acc-add" />
    </div>
  );
};

const SwitcherDialog = ({ onClose }) => {
  const { accounts, active, others, canAdd } = useAccounts();
  const openAccount = useOpenAccount();
  const sheetRef = useRef(null);

  useEffect(() => {
    refreshAccountSummaries();
    const previous = document.activeElement;
    sheetRef.current?.focus();
    const onKey = (event) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const items = sheetRef.current?.querySelectorAll("button:not(:disabled), a[href]");
      if (!items?.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement;
      if (event.shiftKey && (at === first || at === sheetRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && at === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (previous && typeof previous.focus === "function") previous.focus();
    };
  }, [onClose]);

  return createPortal(
    <div className="acc-backdrop" role="presentation" onClick={onClose}>
      <div
        className="acc-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="acc-sheet-title"
        tabIndex={-1}
        ref={sheetRef}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="acc-sheet-head">
          <h2 id="acc-sheet-title">{others.length ? "Switch account" : "Your accounts"}</h2>
          <button type="button" className="acc-close" onClick={onClose} aria-label="Close">
            <i className="fas fa-times" aria-hidden="true" />
          </button>
        </div>
        <ul className="acc-list">
          {accounts.map((account) => (
            <AccountRow
              key={account.userId}
              account={account}
              active={account.userId === active?.userId}
              onSelect={(picked) => {
                onClose();
                openAccount(picked);
              }}
            />
          ))}
        </ul>
        <AddAccountButton canAdd={canAdd} onDone={onClose} className="acc-row acc-add" />
        <Link to="/settings/account" className="acc-manage" onClick={onClose}>
          Manage accounts
        </Link>
      </div>
    </div>,
    document.body,
  );
};

const SwitchingOverlay = ({ account }) =>
  createPortal(
    <div className="acc-switching" role="status" aria-live="assertive">
      <AccountAvatar account={account} />
      <p>Opening {accountName(account)}…</p>
    </div>,
    document.body,
  );

/**
 * Mounted once for the whole app: the switcher itself, the screen shown while
 * another account opens, and what keeps the stored accounts up to date.
 */
const AccountSwitcher = () => {
  const { isAuthenticated, switchingTo } = useAuth();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    const name = takeSwitchNotice();
    if (name) showInfoToast(`You're now using Connect as ${findAccount(activeUserId())?.name || name}`);

    const timer = window.setTimeout(async () => {
      await renewAccounts();
      refreshAccountSummaries();
      registerAccountsForPush(webNotificationService.getBrowserId());
    }, SYNC_DELAY_MS);
    let lastSeen = Date.now();
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastSeen < SUMMARY_ON_RETURN_MS) return;
      lastSeen = Date.now();
      refreshAccountSummaries();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [isAuthenticated]);

  // A tapped notification of another account: the service worker sends the
  // address to open, and index.js switches accounts on the way in.
  useEffect(() => {
    if (!navigator.serviceWorker) return undefined;
    const onMessage = (event) => {
      const { type, url } = event.data || {};
      if (type !== "OPEN_FOR_ACCOUNT" || !url) return;
      // Tells the worker that a page is dealing with it.
      event.ports?.[0]?.postMessage(true);
      if (isCallBusy()) {
        showErrorToast("Finish your call before switching accounts.");
        return;
      }
      const target = new URL(url, window.location.origin);
      if (target.origin === window.location.origin) window.location.assign(target.href);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);

  return (
    <>
      {open && isAuthenticated && !switchingTo && <SwitcherDialog onClose={close} />}
      {switchingTo && <SwitchingOverlay account={switchingTo} />}
    </>
  );
};

export default AccountSwitcher;
