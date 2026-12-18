import { useEffect, useMemo, useState } from "react";
import { ACCOUNTS_CHANGED_EVENT, MAX_ACCOUNTS, activeUserId, readAccounts } from "../utils/accountVault";
import { ACCOUNTS_STORAGE_KEY } from "../utils/storageUtils";

const readState = () => ({ accounts: readAccounts(), activeId: activeUserId() });

/** The accounts signed in on this browser, kept up to date across tabs. */
export const useAccounts = () => {
  const [state, setState] = useState(readState);

  useEffect(() => {
    const refresh = () => setState(readState());
    const onStorage = (event) => {
      if (!event.key || event.key === ACCOUNTS_STORAGE_KEY || event.key === "user") refresh();
    };
    refresh();
    window.addEventListener(ACCOUNTS_CHANGED_EVENT, refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(ACCOUNTS_CHANGED_EVENT, refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return useMemo(() => {
    const { accounts, activeId } = state;
    const others = accounts.filter((account) => account.userId !== activeId);
    return {
      accounts,
      active: accounts.find((account) => account.userId === activeId) || null,
      others,
      unreadElsewhere: others.reduce((sum, account) => sum + (account.expired ? 0 : account.unread || 0), 0),
      canAdd: accounts.filter((account) => !account.expired).length < MAX_ACCOUNTS,
    };
  }, [state]);
};

export default useAccounts;
