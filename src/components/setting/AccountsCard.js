import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../hooks/useAuth";
import { useAccounts } from "../../hooks/useAccounts";
import { refreshAccountSummaries } from "../../services/accountSessions";
import { MAX_ACCOUNTS } from "../../utils/accountVault";
import { showSuccessToast } from "../../utils/toastUtils";
import AccountRow, { accountName } from "../accounts/AccountRow";
import { ADD_ACCOUNT_PATH, useOpenAccount } from "../accounts/useOpenAccount";
import { SettingCard, SettingRow } from "./settingUi";

/** Settings → Account: the accounts signed in on this device. */
const AccountsCard = () => {
  const { logout, removeAccount } = useAuth();
  const { accounts, active, others, canAdd } = useAccounts();
  const openAccount = useOpenAccount();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    refreshAccountSummaries();
  }, []);

  const remove = useCallback(
    (account) => {
      if (!account.expired && !window.confirm(`Log out of ${accountName(account)} on this device?`)) return;
      if (removeAccount(account.userId)) showSuccessToast(`Logged out of ${accountName(account)}`);
    },
    [removeAccount],
  );

  const logoutEverywhere = useCallback(() => {
    if (!window.confirm("Log out of every account on this device?")) return;
    setBusy(true);
    logout({ all: true });
    navigate("/login");
  }, [logout, navigate]);

  return (
    <SettingCard id="accountsCard" title="Accounts on this device">
      <ul className="acc-list acc-settings">
        {accounts.map((account) => {
          const isActive = account.userId === active?.userId;
          return (
            <AccountRow
              key={account.userId}
              account={account}
              active={isActive}
              onSelect={openAccount}
              disabled={busy}
            >
              {!isActive && (
                <button type="button" className="set-btn" onClick={() => remove(account)} disabled={busy}>
                  {account.expired ? "Remove" : "Log out"}
                </button>
              )}
            </AccountRow>
          );
        })}
      </ul>
      <SettingRow
        inputId="addAccount"
        label="Add another account"
        tip={`Stay logged in to up to ${MAX_ACCOUNTS} accounts and switch between them without a password. Anyone who can use this device can open them, so log out on shared devices.`}
        note={canAdd ? undefined : "Log out of one to add another"}
        plain
      >
        <button
          type="button"
          className="set-btn"
          aria-describedby="addAccount-tip"
          onClick={() => navigate(ADD_ACCOUNT_PATH)}
          disabled={busy || !canAdd}
        >
          Add
        </button>
      </SettingRow>
      {others.length > 0 && (
        <SettingRow inputId="logoutAll" label="Log out of all accounts" plain>
          <button type="button" className="set-btn danger" onClick={logoutEverywhere} disabled={busy}>
            Log out all
          </button>
        </SettingRow>
      )}
    </SettingCard>
  );
};

export default AccountsCard;
