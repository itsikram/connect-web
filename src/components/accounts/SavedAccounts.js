import React, { useEffect } from "react";
import { useAuth } from "../../hooks/useAuth";
import { useAccounts } from "../../hooks/useAccounts";
import { refreshAccountSummaries } from "../../services/accountSessions";
import AccountRow, { accountName } from "./AccountRow";
import "./accounts.css";

/**
 * On the login page: accounts still signed in on this browser. Shown when the
 * one in use ended by itself (its session ran out), so the others are one tap
 * away. `onSignInAgain` gets an account that needs its password.
 */
const SavedAccounts = ({ onSignInAgain, disabled }) => {
  const { switchAccount, removeAccount } = useAuth();
  const { accounts } = useAccounts();

  useEffect(() => {
    refreshAccountSummaries();
  }, []);

  if (accounts.length === 0) return null;

  const pick = async (account) => {
    // Nobody has shown yet who they are: App lock still asks.
    const result = await switchAccount(account.userId, { unlocked: false });
    if (result && !result.success) onSignInAgain?.(account);
  };

  return (
    <section className="acc-saved" aria-label="Accounts on this device">
      <ul className="acc-list">
        {accounts.map((account) => (
          <AccountRow key={account.userId} account={account} onSelect={pick} disabled={disabled}>
            <button
              type="button"
              className="acc-remove"
              onClick={() => removeAccount(account.userId)}
              aria-label={`Remove ${accountName(account)} from this device`}
              title="Remove from this device"
            >
              <i className="fas fa-times" aria-hidden="true" />
            </button>
          </AccountRow>
        ))}
      </ul>
      <p className="acc-or">or log in to another account</p>
    </section>
  );
};

export default SavedAccounts;
