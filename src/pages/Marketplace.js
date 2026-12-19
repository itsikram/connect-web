import React from "react";
import { Link } from "react-router-dom";
import "./Marketplace.css";

// Not built yet. (This file used to hold an early emotion detector that turned
// the camera on and sent pictures to a server on localhost; the working one is
// pages/EmotionDetector.js.)
const Marketplace = () => (
  <div className="marketplace-soon">
    <i className="fas fa-store" aria-hidden="true" />
    <h1>Marketplace</h1>
    <p>Buying and selling is coming soon.</p>
    <Link to="/menu">Back to the menu</Link>
  </div>
);

export default Marketplace;
