// Open the walkie-talkie panel (mounted once in Main.js) with a connect.
export const WALKIE_OPEN_EVENT = "connect:walkie-open";

export const openWalkieTalkie = ({ peerId, peerName, peerPic } = {}) => {
  if (!peerId) return;
  window.dispatchEvent(
    new CustomEvent(WALKIE_OPEN_EVENT, {
      detail: { peerId: String(peerId), peerName: peerName || "", peerPic: peerPic || "" },
    }),
  );
};

// How the voice is getting through, for the status line.
export const linkLabel = (link) => {
  switch (link) {
    case "lan":
      return "Local network";
    case "internet":
      return "Internet (direct)";
    case "turn":
      return "Internet (TURN relay)";
    case "relay":
      return "Server relay";
    default:
      return "Connecting…";
  }
};
