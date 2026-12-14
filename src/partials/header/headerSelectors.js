export const formatBadgeCount = (count) => (count > 99 ? "99+" : count);

export const selectUnreadMessageCount = (state) => {
  const myId = state.profile?._id;
  const list = state.message;
  if (!myId || !Array.isArray(list)) return 0;
  const me = String(myId);
  let count = 0;
  for (let i = 0; i < list.length; i += 1) {
    const messages = list[i]?.messages;
    if (!messages) continue;
    for (let j = 0; j < messages.length; j += 1) {
      const msg = messages[j];
      if (msg && String(msg.receiverId) === me && msg.isSeen !== true) {
        count += 1;
      }
    }
  }
  return count;
};

// Messages have their own badge, so they are left out of the bell's count.
export const selectUnseenNotificationCount = (state) => {
  const list = state.notification;
  if (!Array.isArray(list)) return 0;
  let count = 0;
  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    if (item && item.type !== "message" && item.isSeen !== true) count += 1;
  }
  return count;
};
