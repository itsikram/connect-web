import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../hooks/useAuth";
import { showErrorToast } from "../../utils/toastUtils";

export const ADD_ACCOUNT_PATH = "/login?add=1";

/** Switches to an account, or opens the login page when it has to sign in again. */
export const useOpenAccount = () => {
  const { switchAccount } = useAuth();
  const navigate = useNavigate();
  return useCallback(
    async (account) => {
      const result = await switchAccount(account.userId);
      if (result?.code === "expired") {
        navigate(ADD_ACCOUNT_PATH, { state: { signInAs: account.name || "" } });
      } else if (result && !result.success) {
        showErrorToast(result.error);
      }
      return result;
    },
    [navigate, switchAccount],
  );
};

export default useOpenAccount;
