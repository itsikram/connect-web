import React from 'react';
import '../skeleton.css';

// The cover photo while it loads.
const CpSkleton = ({ count = 1 }) => {
  return Array(count).fill(0).map((_, index) => (
    <span key={index} className="sk sk-square sk-image sk-image-cover" aria-hidden="true" />
  ));
};

export default CpSkleton;
