import React, { memo } from "react";
import ConnectIcon from "../icons/ConnectIcon";
import { MESSAGE_STATUS_LABELS } from "../../utils/messageStatus";
import "./MessageStatusIcon.css";

const ICONS = {
  pending: "wifi-off",
  sent: "check",
  delivered: "check-double",
  seen: "eye",
};

/**
 * Status of one of my messages: no internet (not sent), one check (sent),
 * two checks (delivered: the receiver opened the app), eye (seen).
 * Sized and colored by CSS (`.message-status-icon.<status>`).
 */
const MessageStatusIcon = ({ status, className = "", title }) => {
  const label = title || MESSAGE_STATUS_LABELS[status] || "";
  return (
    <span
      className={`message-status-icon ${status} ${className}`.trim()}
      title={label}
      aria-label={label}
      role="img"
      data-status={status}
    >
      <ConnectIcon name={ICONS[status] || "check"} />
    </span>
  );
};

export default memo(MessageStatusIcon);
