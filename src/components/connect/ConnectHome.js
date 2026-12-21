import React, { useState } from "react";
import { useSelector } from "react-redux";
import ConnectRequests from "./ConnectRequests";
import ConnectsSuggest from "./ConnectSuggest";
import ConnectSentRequests from "./ConnectSentRequests";
import ConnectCacheManager from "../../utils/connectCacheManager";

let ConnectHome = () => {
    const myProfileId = useSelector((state) => state.profile?._id);
    const [incomingCount, setIncomingCount] = useState(() => {
        const cached = myProfileId
            ? ConnectCacheManager.getCachedRequests(myProfileId)
            : null;
        return Array.isArray(cached) ? cached.length : 0;
    });

    // Incoming requests lead only while there are some; otherwise they go last.
    // The keys let React move a section without mounting (and loading) it again.
    const requests = <ConnectRequests key="requests" onCountChange={setIncomingCount} />;
    const suggestions = <ConnectsSuggest key="suggestions" className="" />;
    const sent = <ConnectSentRequests key="sent" />;

    return (
        <div className="mb-5">
            {incomingCount > 0
                ? [requests, suggestions, sent]
                : [suggestions, sent, requests]}
        </div>
    );
};

export default ConnectHome;
