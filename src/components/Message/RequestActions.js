import React, { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import api from "../../api/api";
import ConnectCacheManager from "../../utils/connectCacheManager";
import { getProfileSuccess } from "../../services/actions/profileActions";
import { showErrorToast } from "../../utils/toastUtils";

/** Accept / Delete on the row of someone who sent me a connect request. */
const RequestActions = ({ personId, name, onAnswered }) => {
  const [busy, setBusy] = useState(false);
  const myProfile = useSelector((state) => state.profile);
  const dispatch = useDispatch();

  const answer = async (event, accept) => {
    event.stopPropagation(); // the row itself opens the chat
    if (busy) return;
    setBusy(true);
    try {
      // Accepted as the relation the sender asked for.
      const { data } = await api.post(accept ? "/connects/reqAccept" : "/connects/reqDelete", {
        profile: personId,
      });
      if (accept && data?.myProfile) dispatch(getProfileSuccess({ ...myProfile, ...data.myProfile }));
      ConnectCacheManager.removeProfile(myProfile._id, "requests", personId);
      onAnswered(personId, accept);
    } catch (error) {
      showErrorToast(error?.response?.data?.message || "That did not work. Please try again.");
      onAnswered(personId, null); // it may have been answered elsewhere
    } finally {
      setBusy(false);
    }
  };

  const stop = (event) => event.stopPropagation();
  return (
    <span className="request-actions" onKeyDown={stop}>
      <button type="button" className="request-accept" disabled={busy} onClick={(e) => answer(e, true)} aria-label={`Accept ${name}`}>
        Accept
      </button>
      <button type="button" className="request-delete" disabled={busy} onClick={(e) => answer(e, false)} aria-label={`Delete the request of ${name}`}>
        Delete
      </button>
    </span>
  );
};

export default RequestActions;
