import React, { useEffect } from "react";
import { Link } from "react-router-dom";
import { APP_NAME, CONTACT_EMAIL } from "./legalConfig";
import "./Legal.css";

const MAIL_SUBJECT = encodeURIComponent(`Delete my ${APP_NAME} account`);

// Google Play asks for a public page that says how to delete an account and
// what is deleted. The list matches utils/deleteUserData.js on the server.
const DeleteAccount = () => {
  useEffect(() => {
    document.title = `Delete your account | ${APP_NAME}`;
  }, []);

  return (
    <div className="legal-page">
      <h1>Delete your {APP_NAME} account</h1>
      <p>
        You can delete your {APP_NAME} account and everything in it at any time, in the
        app or on this website. It is free, and there is no waiting period.
      </p>

      <h2>In the app or on the website</h2>
      <ol>
        <li>Sign in to {APP_NAME}.</li>
        <li>Open <strong>Menu</strong>, then <strong>Settings</strong>, then <strong>Account</strong>.</li>
        <li>
          Next to <strong>Delete account</strong>, choose <strong>Delete</strong>, enter your
          password and confirm.
        </li>
      </ol>
      <p>
        On the website you can go straight to <Link to="/settings/account">account settings</Link>.
      </p>

      <h2>If you cannot sign in</h2>
      <p>
        Write to <a href={`mailto:${CONTACT_EMAIL}?subject=${MAIL_SUBJECT}`}>{CONTACT_EMAIL}</a>{" "}
        from the email address of your account and give your username. We check that the
        account is yours and delete it within 30 days. First try{" "}
        <Link to="/forgot-password">resetting your password</Link>; that is quicker.
      </p>

      <h2>What is deleted</h2>
      <p>These are removed at once, and we cannot bring them back:</p>
      <ul>
        <li>Your profile, sign-in details, settings and face login data.</li>
        <li>Your posts, stories, videos, comments and reactions, and the photos and videos in them.</li>
        <li>Your messages, for you and for the people you wrote with, and the files in them.</li>
        <li>Your connects, blocks, reports and notifications.</li>
        <li>Your notes, tasks, habits, reminders, calendar and flashcards.</li>
        <li>Your fitness, meal, weight and recovery records.</li>
        <li>Your AI chats.</li>
        <li>Your coins, purchases and wallet history. Coins cannot be paid out afterwards.</li>
      </ul>

      <h2>What may stay</h2>
      <ul>
        <li>Copies that other people saved or shared before you deleted your account.</li>
        <li>Files you saved to your own phone or to your own Google Drive.</li>
        <li>
          Records we must keep by law, or to handle a safety report, fraud or a dispute, for
          as long as that takes.
        </li>
      </ul>

      <h2>Deleting only part of your data</h2>
      <p>
        You do not have to delete your account to remove something. Posts, stories, videos,
        comments, messages, notes and fitness entries each have their own delete button, and
        face login can be switched off in <strong>Settings</strong>, <strong>Account</strong>.
        For anything else, write to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>

      <div className="legal-nav">
        <Link to="/privacy-policy">Privacy Policy</Link>
        <Link to="/terms-of-service">Terms of Service</Link>
        <Link to="/child-safety">Child safety</Link>
        <Link to="/">Home</Link>
      </div>
    </div>
  );
};

export default DeleteAccount;
