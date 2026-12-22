import React from 'react';
import '../skeleton.css';

// The 100px picture of a connect row (profile › connects) while it loads.
const ImageSkleton = ({ count = 1 }) => {
  return Array(count).fill(0).map((_, index) => (
    <span key={index} className="sk sk-square" style={{ width: 100, height: 100 }} aria-hidden="true" />
  ));
};

export default ImageSkleton;
