import React, { useEffect } from "react";
import { Link } from "react-router-dom";
import { APP_NAME, CONTACT_EMAIL, PRIVACY_UPDATED } from "./legalConfig";
import "./Legal.css";

const PrivacyPolicy = () => {
  useEffect(() => {
    document.title = `Privacy Policy | ${APP_NAME}`;
  }, []);

  return (
    <div className="legal-page">
      <h1>Privacy Policy</h1>
      <p className="legal-updated">Last updated: {PRIVACY_UPDATED}</p>

      <p>
        This Privacy Policy explains how {APP_NAME} ("we", "us") collects, uses and
        shares information when you use our website and mobile apps (the "Service").
        By using the Service you agree to this policy.
      </p>

      <h2>1. Information we collect</h2>
      <ul>
        <li><strong>Account information:</strong> name, username, email, date of birth, gender, phone number if you give one, password (stored hashed) and profile photo.</li>
        <li><strong>Content you create:</strong> posts, comments, messages, photos, videos, voice notes, files and other content you upload or share.</li>
        <li><strong>Calls and walkie-talkie:</strong> audio, video and shared screens are sent in real time to the person you are talking to. We do not record them. The microphone is used only while you talk, record, use voice typing, or have a call or the walkie-talkie open; on Android a notification shows this while it runs in the background.</li>
        <li><strong>Face login:</strong> if you turn it on, a few camera pictures are sent to our own face service, which turns them into a list of numbers. We keep the numbers, not the pictures, use them only to sign you in, and delete them when you switch face login off or delete your account. We do not share them.</li>
        <li><strong>Mood from your face:</strong> the emotion detector and the face mode in chats guess an expression such as "happy" from the camera. This is done on your device where it can be; otherwise single pictures go to our own face service for that one answer. If you share your mood in a chat, the other person sees the result, not the picture. It is a guess for fun, not a medical reading.</li>
        <li><strong>Location:</strong> approximate or precise location, only when you grant permission, for maps and for sharing where you are in a chat. The version of our app from Google Play does not use your location.</li>
        <li><strong>Health and fitness:</strong> what you enter in the fitness, meal, recovery, blood pressure, habit and focus tools, such as age, height, weight, meals, workouts and recovery check-ins (see section 5).</li>
        <li><strong>Payments and wallet:</strong> transaction history and balances. Card details are handled by our payment providers and are not stored on our servers.</li>
        <li><strong>AI features:</strong> prompts, voice input and files you send to AI assistants, and answers you report to us.</li>
        <li><strong>Reports and blocks:</strong> what you report, why, and whom you block. The other person is not told who reported them.</li>
        <li><strong>Device and usage data:</strong> IP address, device type, browser, app version, push-notification tokens, log data and cookies or local storage.</li>
      </ul>

      <h2>2. How we use information</h2>
      <ul>
        <li>To provide, operate and improve the Service, including messaging, calls, feeds, games and marketplace.</li>
        <li>To authenticate you and keep your account secure.</li>
        <li>To send notifications, service messages and password-reset emails.</li>
        <li>To personalise content and recommendations.</li>
        <li>To detect, prevent and respond to fraud, abuse and violations of our Terms.</li>
        <li>To comply with legal obligations.</li>
      </ul>

      <h2>3. How we share information</h2>
      <p>We do not sell your personal information. We share it only:</p>
      <ul>
        <li>With other users, according to your settings and what you choose to share.</li>
        <li>
          With service providers that help us run the Service, and only what they need for it: hosting and
          file storage (including Google Drive and Cloudinary), calls (Agora), push notifications (Google
          Firebase and Expo), voice typing and AI answers (Google, OpenAI, Anthropic, Groq and Deepgram) and payments.
        </li>
        <li>With advertising partners such as Google, which use cookies to show ads on public pages of our website and to measure how well our own ads work (see section 4). Our mobile apps show no ads and do not contain these tools.</li>
        <li>When required by law, or to protect the rights, safety and property of our users or others.</li>
        <li>In connection with a merger, acquisition or sale of assets, with notice to you.</li>
      </ul>

      <h2>4. Advertising and cookies</h2>
      <p>
        Some public pages of our website show ads served by Google AdSense. To do this:
      </p>
      <ul>
        <li>Third-party vendors, including Google, use cookies to serve ads based on your prior visits to this website or other websites.</li>
        <li>Google's use of advertising cookies enables it and its partners to serve ads to you based on your visits to this and/or other sites on the Internet.</li>
      </ul>
      <p>
        We also advertise {APP_NAME} on Google. To see which of our ads work, our website uses Google Tag
        Manager and Google Ads while you are not signed in:
      </p>
      <ul>
        <li>Google receives the pages you open, what you do on them (such as scrolling, clicking a link or sending a form), your IP address and details of your device and browser. It uses cookies to tell whether you came from one of our ads and went on to the sign-up page, and can use your visit to show you our ads on other websites.</li>
        <li>If there is an email address, phone number or postal address on the page, for example one you type into the sign-up or log-in form, Google's tag can send it to Google in scrambled (hashed) form. Google uses it to match your visit to a Google account that saw our ad.</li>
        <li>This stops when you sign in, so it does not cover your feed, messages or calls. It does not run on password-reset links or in our mobile apps.</li>
      </ul>
      <p>Your choices about both:</p>
      <ul>
        <li>
          You may opt out of personalised advertising by visiting{' '}
          <a href="https://www.google.com/settings/ads" target="_blank" rel="noopener noreferrer">Google Ads Settings</a>,
          or opt out of some third-party vendors' use of cookies for personalised advertising at{' '}
          <a href="https://www.aboutads.info/choices/" target="_blank" rel="noopener noreferrer">www.aboutads.info</a>.
        </li>
        <li>
          Learn more about how Google uses information from sites that use its services at{' '}
          <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener noreferrer">policies.google.com/technologies/partner-sites</a>.
        </li>
        <li>Where the law requires it (for example in the EEA, UK and Switzerland), we ask for your consent before personalised ads or non-essential cookies are used, and you can change your choice at any time.</li>
      </ul>
      <p>
        We do not show ads on sign-in screens, inside your private messages and calls, or in our mobile apps.
      </p>

      <h2>5. Health information</h2>
      <p>
        We use what you enter in the health and fitness tools only to show it to you, to work out
        goals and reminders, and to answer you when you ask an AI coach, in which case the question
        and the entries it needs are sent to the AI provider. We never use it for advertising, never
        sell it, and never show it to other users unless you share it yourself. Private recovery notes
        are stored encrypted. These tools do not diagnose or treat anything and do not replace a doctor.
      </p>

      <h2>6. Data retention and deletion</h2>
      <p>
        We keep your information for as long as your account is active. When you delete your
        account, your profile, posts, messages, files and records are deleted at once, except
        what we must keep for legal, security or dispute-resolution reasons. Secure messages
        are deleted after they are opened, or after 24 hours.{" "}
        <Link to="/delete-account">How to delete your account</Link>.
      </p>

      <h2>7. Your rights and choices</h2>
      <ul>
        <li>Access, update or correct your profile information in the app.</li>
        <li>Delete your account yourself in Settings, or ask us for a copy or deletion of your data.</li>
        <li>Block or report anyone, from their profile, a chat or what they posted.</li>
        <li>Withdraw device permissions (camera, microphone, location, notifications) in your device settings.</li>
        <li>Depending on where you live, you may have additional rights under laws such as GDPR or CCPA.</li>
      </ul>

      <h2>8. Security</h2>
      <p>
        We use reasonable technical and organisational measures to protect your
        information, including encryption in transit. No method of transmission or
        storage is completely secure, so we cannot guarantee absolute security.
      </p>

      <h2>9. Children</h2>
      <p>
        The Service is not intended for children under 13 (or the minimum age in your
        country). We do not knowingly collect information from them. If you believe a
        child has given us information, contact us and we will delete it. See also our{" "}
        <Link to="/child-safety">child safety standards</Link>.
      </p>

      <h2>10. International transfers</h2>
      <p>
        Your information may be processed in countries other than your own. We take
        steps to ensure it receives an adequate level of protection.
      </p>

      <h2>11. Changes to this policy</h2>
      <p>
        We may update this policy from time to time. We will post the new version here
        and update the date above. Significant changes will be notified in the app.
      </p>

      <h2>12. Contact us</h2>
      <p>
        Questions or requests: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
      </p>

      <div className="legal-nav">
        <Link to="/terms-of-service">Terms of Service</Link>
        <Link to="/child-safety">Child safety</Link>
        <Link to="/delete-account">Delete your account</Link>
        <Link to="/">Home</Link>
      </div>
    </div>
  );
};

export default PrivacyPolicy;
