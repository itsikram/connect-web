/**
 * What the pages of this site may load and run (Content Security Policy).
 * server.js adds the parts that only work as a real header.
 */

// Check if we're in development mode (localhost, 127.0.0.1, or local network IPs)
const hostname = window.location.hostname;
const isDevelopment = hostname === 'localhost' ||
                      hostname === '127.0.0.1' ||
                      hostname.startsWith('192.168.') ||
                      hostname.startsWith('10.') ||
                      (hostname.startsWith('172.') &&
                       parseInt(hostname.split('.')[1]) >= 16 &&
                       parseInt(hostname.split('.')[1]) <= 31);

const hasSession = () => {
    try {
        return [localStorage, sessionStorage].some((storage) => {
            const user = JSON.parse(storage.getItem('user') || 'null');
            return !!(user && (user.accessToken || user.refreshToken));
        });
    } catch (_) {
        return false;
    }
};

// What the app itself loads from elsewhere: Google sign-in, the map of a shared
// location and the face model's runtime. As narrow as possible: a whole CDN
// would serve anybody's script.
const APP_SCRIPTS = 'https://accounts.google.com/gsi/ https://maps.googleapis.com https://maps.gstatic.com https://cdn.jsdelivr.net/npm/@mediapipe/';

// AdSense (ads, ad-quality checks and the consent message) and the Google Tag
// Manager (index.html) bring scripts written into the page. They run for
// visitors only: once somebody is signed in no such script may run, so markup
// smuggled into a post or chat can't read the session.
const VISITOR_SCRIPTS = "'unsafe-inline' https://www.google.com https://apis.google.com https://www.googletagmanager.com https://pagead2.googlesyndication.com https://*.googlesyndication.com https://*.doubleclick.net https://*.googleadservices.com https://adservice.google.com https://*.adtrafficquality.google https://fundingchoicesmessages.google.com https://*.gstatic.com";
const appOnly = hasSession() && !isDevelopment; // the development server needs its own scripts

const csp = `
  default-src 'self';
  script-src 'self' 'unsafe-eval' ${APP_SCRIPTS}${appOnly ? '' : ` ${VISITOR_SCRIPTS}`};
  style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com https://www.googletagmanager.com;
  style-src-elem 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com https://www.googletagmanager.com;
  font-src 'self' https://fonts.gstatic.com;
  img-src 'self' data: https:${isDevelopment ? ' http:' : ''} blob:;
  media-src 'self' data: https:${isDevelopment ? ' http:' : ''} blob:;
  connect-src 'self' https: wss: ws:${isDevelopment ? ' http:' : ''};
  frame-src 'self' https://www.google.com https://maps.google.com https://accounts.google.com https://www.youtube.com https://www.youtube-nocookie.com https://www.googletagmanager.com https://*.googlesyndication.com https://*.doubleclick.net https://*.google.com https://*.adtrafficquality.google https://fundingchoicesmessages.google.com;
  object-src 'none';
  base-uri 'self';
  form-action 'self';
`;

// Apply CSP if not already set
if (!document.querySelector('meta[http-equiv="Content-Security-Policy"]')) {
    const meta = document.createElement('meta');
    meta.httpEquiv = 'Content-Security-Policy';
    meta.content = csp.trim();
    document.head.appendChild(meta);
}

// Additional security measures
window.addEventListener('load', () => {
    // Disable right-click context menu in production-like environments (optional)
    // process is not available in the browser, so use hostname-based detection
    if (!isDevelopment) {
        document.addEventListener('contextmenu', (e) => {
            // Allow right-click on input fields and text areas
            if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
                return;
            }
            e.preventDefault();
        });

        // Disable F12, Ctrl+Shift+I, etc.
        document.addEventListener('keydown', (e) => {
            if (e.key === 'F12' || 
                (e.ctrlKey && e.shiftKey && e.key === 'I') ||
                (e.ctrlKey && e.shiftKey && e.key === 'C') ||
                (e.ctrlKey && e.key === 'U')) {
                e.preventDefault();
            }
        });
    }
});

console.log('🔒 Security headers and CSP applied');
