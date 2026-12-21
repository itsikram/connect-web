import React, { useEffect } from "react";
import { Link } from "react-router-dom";
import { APP_NAME, CONTACT_EMAIL, LAST_UPDATED } from "./legalConfig";
import "./Legal.css";

// Google Play asks social apps for published standards against child sexual
// abuse and exploitation (CSAE), with the app's name and a contact.
const ChildSafety = () => {
  useEffect(() => {
    document.title = `Child safety standards | ${APP_NAME}`;
  }, []);

  return (
    <div className="legal-page">
      <h1>Child safety standards</h1>
      <p className="legal-updated">Last updated: {LAST_UPDATED}</p>

      <p>
        {APP_NAME} does not allow child sexual abuse and exploitation (CSAE) in any form. These
        standards apply to the {APP_NAME} apps and to connect-bd.online: to profiles, posts,
        stories, videos, comments, messages, calls and anything made with our AI features.
      </p>

      <h2>What is forbidden</h2>
      <ul>
        <li>Child sexual abuse material (CSAM): any picture, video, text or link that sexualises a child, including drawn, edited and AI-generated material.</li>
        <li>Grooming: contacting a child to win their trust for a sexual purpose, or asking them for sexual pictures or to meet.</li>
        <li>Sextortion: threatening to share private pictures of a child.</li>
        <li>Trafficking or offering a child for sex.</li>
        <li>Sexual comments about children, and praising or asking for any of the above.</li>
      </ul>

      <h2>How to report</h2>
      <p>If a child is in danger right now, call the police first. In Bangladesh, dial 999, or 1098 for the child helpline.</p>
      <ul>
        <li>In the app, open the menu of the post, story, video, comment, message or profile and choose <strong>Report</strong>. From the same place you can block the person.</li>
        <li>
          Or write to{" "}
          <a href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent("Child safety report")}`}>{CONTACT_EMAIL}</a>{" "}
          with the subject "Child safety report". You do not need an account. Say where you saw it; do not attach or forward the material itself.
        </li>
      </ul>
      <p>The person you report is not told who reported them.</p>

      <h2>What we do</h2>
      <ul>
        <li>We look at child safety reports before all others.</li>
        <li>We remove the material and close the account of whoever shared it.</li>
        <li>
          We report confirmed CSAM to the authorities, such as the police in Bangladesh or the{" "}
          <a href="https://report.cybertip.org/" target="_blank" rel="noopener noreferrer">NCMEC CyberTipline</a>, and
          keep the evidence that the law asks for.
        </li>
        <li>We follow the child safety laws that apply to us and answer lawful requests from the authorities.</li>
      </ul>

      <h2>Age</h2>
      <p>
        {APP_NAME} is not for children under 13. If you know of a younger child with an account,
        tell us and we will remove it.
      </p>

      <h2>Contact for child safety</h2>
      <p>
        Authorities, child protection organisations and app stores can reach the person
        responsible at <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>

      <div className="legal-nav">
        <Link to="/terms-of-service">Terms of Service</Link>
        <Link to="/privacy-policy">Privacy Policy</Link>
        <Link to="/delete-account">Delete your account</Link>
        <Link to="/">Home</Link>
      </div>
    </div>
  );
};

export default ChildSafety;
