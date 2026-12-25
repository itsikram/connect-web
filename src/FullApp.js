import "./rtc/agoraInit";
import React, { useEffect } from 'react';
import { Provider } from 'react-redux';
import { BrowserRouter as BR, useLocation } from 'react-router-dom';
import App from './App';
import store from './store';
import { hasStoredSession } from './publicRoutes';
import { adsRequested, isAdPage } from './utils/adsense';

// The ad script cannot be unloaded, so moving on from a page with ads (say
// /download-app to /signup) loads the next page afresh, without them.
const LeaveAdsBehind = () => {
  const { pathname } = useLocation();
  useEffect(() => {
    if (adsRequested() && !isAdPage(pathname, { signedIn: hasStoredSession() })) {
      window.location.reload();
    }
  }, [pathname]);
  return null;
};

// The whole app (feed, chat, calls, games...). Loaded as its own chunk so
// logged-out visitors on public pages never download it; see index.js.
const FullApp = () => (
  <Provider store={store}>
    <BR future={{ v7_relativeSplatPath: true, v7_startTransition: true }}>
      <LeaveAdsBehind />
      <App />
    </BR>
  </Provider>
);

export default FullApp;
