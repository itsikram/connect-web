/**
 * Security headers and Content Security Policy configuration
 * This file helps improve the security of the web application
 */

// Content Security Policy
// Google AdSense needs its script and frame hosts below (ads, ad-quality
// checks and the consent message); images/connections already allow https:.
// Google Tag Manager (index.html) needs its host for scripts, frames and the
// styles of its Preview mode.
// Check if we're in development mode (localhost, 127.0.0.1, or local network IPs)
const hostname = window.location.hostname;
const isDevelopment = hostname === 'localhost' || 
                      hostname === '127.0.0.1' ||
                      hostname.startsWith('192.168.') ||
                      hostname.startsWith('10.') ||
                      (hostname.startsWith('172.') && 
                       parseInt(hostname.split('.')[1]) >= 16 && 
                       parseInt(hostname.split('.')[1]) <= 31);

const csp = isDevelopment ? `
  default-src 'self';
  script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.google.com https://www.gstatic.com https://apis.google.com https://maps.googleapis.com https://accounts.google.com https://cdn.jsdelivr.net https://www.googletagmanager.com https://pagead2.googlesyndication.com https://*.googlesyndication.com https://*.doubleclick.net https://*.googleadservices.com https://adservice.google.com https://*.adtrafficquality.google https://fundingchoicesmessages.google.com https://*.gstatic.com;
  style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com https://www.googletagmanager.com;
  style-src-elem 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com https://www.googletagmanager.com;
  font-src 'self' https://fonts.gstatic.com;
  img-src 'self' data: https: http: blob:;
  media-src 'self' data: https: http: blob:;
  connect-src 'self' http://localhost:* http://127.0.0.1:* http: https: wss: ws:;
  frame-src 'self' https://www.google.com https://maps.google.com https://accounts.google.com https://www.youtube.com https://www.youtube-nocookie.com https://www.googletagmanager.com https://*.googlesyndication.com https://*.doubleclick.net https://*.google.com https://*.adtrafficquality.google https://fundingchoicesmessages.google.com;
  object-src 'none';
  base-uri 'self';
  form-action 'self';
` : `
  default-src 'self';
  script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.google.com https://www.gstatic.com https://apis.google.com https://maps.googleapis.com https://accounts.google.com https://cdn.jsdelivr.net https://www.googletagmanager.com https://pagead2.googlesyndication.com https://*.googlesyndication.com https://*.doubleclick.net https://*.googleadservices.com https://adservice.google.com https://*.adtrafficquality.google https://fundingchoicesmessages.google.com https://*.gstatic.com;
  style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com https://www.googletagmanager.com;
  style-src-elem 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com https://www.googletagmanager.com;
  font-src 'self' https://fonts.gstatic.com;
  img-src 'self' data: https: blob:;
  media-src 'self' data: https: blob:;
  connect-src 'self' https: wss: ws:;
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
