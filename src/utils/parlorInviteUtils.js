import { createInviteUtils } from "./createInviteUtils";

/** What this tab remembers about the invites of Chor Police, Call Break and 8 Ball Pool. */
export const PARLOR_INVITES = {
  police: createInviteUtils("police"),
  callbreak: createInviteUtils("callbreak"),
  pool: createInviteUtils("pool"),
};
