import React, { Fragment, useEffect, useState, lazy, Suspense } from 'react';
import Main from './pages/Main';
import './App.css';
import 'bootstrap/dist/css/bootstrap.min.css';
import './assets/fontawesome/css/all.min.css';
import './assets/css/connect-icons.css';
import './assets/css/connect-icons-motion.css';
import './assets/css/reaction-motion.css';
import './assets/css/style.scss';
import './assets/css/auth.css';
import './assets/css/video-call.css';
import 'nprogress/nprogress.css';
import './assets/css/nprogress-overrides.css';
import './assets/css/portfolio.scss';
import './assets/css/ui-polish.css';
import './assets/css/liquid-glass.css';
import process from 'process';
import { AuthProvider } from './contexts/AuthContext';
import AppLock from './components/AppLock/AppLock';
import AccountSwitcher from './components/accounts/AccountSwitcher';
import { CallMinimizeProvider } from './contexts/CallMinimizeContext';
import { WatchPipProvider } from './contexts/WatchPipContext';
import ErrorBoundary from './components/ErrorBoundary';
import VoiceInputEnhancer from './components/VoiceInputEnhancer';
import VoiceHelp from './components/VoiceHelp/VoiceHelp';
import './utils/configValidation';
import { startUpdateChecks } from './utils/appUpdate';
window.process = process;

const DownloadAppModal = lazy(() =>
  import('./components/modal/DownloadAppModal')
);

function App() {
  const [showDownloadModal, setShowDownloadModal] = useState(false);

  // Block pinch / multi-touch zoom on mobile. public/index.html already does
  // this on iOS before the app loads; this covers Android, and replaces the
  // zoomable viewport that server.js gives to / and /about.
  useEffect(() => {
    document
      .querySelector('meta[name="viewport"]')
      ?.setAttribute(
        'content',
        'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover'
      );

    const preventGesture = (e) => e.preventDefault();
    const preventMultiTouch = (e) => {
      if (e.touches && e.touches.length > 1) e.preventDefault();
    };

    document.addEventListener('gesturestart', preventGesture, { passive: false });
    document.addEventListener('gesturechange', preventGesture, { passive: false });
    document.addEventListener('gestureend', preventGesture, { passive: false });
    document.addEventListener('touchmove', preventMultiTouch, { passive: false });

    return () => {
      document.removeEventListener('gesturestart', preventGesture);
      document.removeEventListener('gesturechange', preventGesture);
      document.removeEventListener('gestureend', preventGesture);
      document.removeEventListener('touchmove', preventMultiTouch);
    };
  }, []);


  // Not in development, where bundles have no version in their name.
  useEffect(
    () => (process.env.NODE_ENV === 'production' ? startUpdateChecks() : undefined),
    []
  );

  // Offer the native app only to phone visitors who are not already in the
  // installed app, and not the moment the page opens. iPhones get the
  // dedicated iOS install banner instead.
  useEffect(() => {
    try {
      if (localStorage.getItem('download_app_modal_dismissed')) return undefined;
    } catch (e) {
      // ignore
    }
    const ua = window.navigator.userAgent.toLowerCase();
    const isIos =
      /iphone|ipad|ipod/.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isPhone =
      /android|mobi/.test(ua) ||
      (window.matchMedia?.('(pointer: coarse)').matches && window.innerWidth < 900);
    const isStandalone =
      window.navigator.standalone === true ||
      window.matchMedia?.('(display-mode: standalone)').matches;
    if (isIos || !isPhone || isStandalone) return undefined;
    const timer = window.setTimeout(() => {
      // The Download App page already shows every install option.
      if (window.location.pathname.startsWith('/download-app')) return;
      setShowDownloadModal(true);
    }, 12000);
    return () => window.clearTimeout(timer);
  }, []);

  const handleCloseDownloadModal = () => {
    try {
      localStorage.setItem('download_app_modal_dismissed', 'true');
    } catch (e) {
      // Ignore localStorage errors
    }
    setShowDownloadModal(false);
  };

  return (
    <ErrorBoundary>
      <AuthProvider>
        <CallMinimizeProvider>
          <WatchPipProvider>
            <Fragment>
              <Main />
              <AccountSwitcher />
              <AppLock />
              <VoiceInputEnhancer />
              <VoiceHelp />
              {showDownloadModal && (
                <Suspense fallback={null}>
                  <DownloadAppModal isOpen onClose={handleCloseDownloadModal} />
                </Suspense>
              )}
            </Fragment>
          </WatchPipProvider>
        </CallMinimizeProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;
