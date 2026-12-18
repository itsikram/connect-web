import React from "react";
import config from "../../config/config.json";
import { PROFILE_IMG_REFERRER_POLICY, sanitizeProfileImageUrl } from "../../utils/profileImage";
import { formatBadgeCount } from "../../partials/header/headerSelectors";
import "./accounts.css";

export const accountName = (account) => account?.name || "Connect account";

export const AccountAvatar = ({ account }) => (
  <img
    className="acc-avatar"
    src={sanitizeProfileImageUrl(account?.avatar, 96) || config?.defaultProfile}
    alt=""
    referrerPolicy={PROFILE_IMG_REFERRER_POLICY}
    onError={(event) => {
      if (config?.defaultProfile && event.currentTarget.src !== config.defaultProfile) {
        event.currentTarget.src = config.defaultProfile;
      }
    }}
  />
);

const detailOf = (account, active) => {
  if (active) return "In use now";
  if (account.expired) return "Log in again to use";
  return account.username ? `@${account.username}` : "Tap to switch";
};

/** One account: picture, name, and a tick, unread count or "log in again". */
const AccountRow = ({ account, active = false, onSelect, disabled, children }) => {
  const unread = !active && !account.expired ? account.unread || 0 : 0;
  const name = accountName(account);
  const label = active
    ? `${name}, in use now`
    : `${account.expired ? "Log in again as" : "Switch to"} ${name}${unread ? `, ${unread} new` : ""}`;
  return (
    <li className="acc-item">
      <button
        type="button"
        className={`acc-row${active ? " is-active" : ""}${account.expired ? " is-expired" : ""}`}
        onClick={() => onSelect?.(account)}
        disabled={disabled || active}
        aria-current={active ? "true" : undefined}
        aria-label={label}
        data-speak={label}
      >
        <AccountAvatar account={account} />
        <span className="acc-copy">
          <strong>{name}</strong>
          <span>{detailOf(account, active)}</span>
        </span>
        {active && <i className="fas fa-check-circle acc-check" aria-hidden="true" />}
        {unread > 0 && (
          <span className="acc-badge" aria-hidden="true">
            {formatBadgeCount(unread)}
          </span>
        )}
      </button>
      {children}
    </li>
  );
};

export default AccountRow;
