import React from 'react';
import '../skeleton.css';

// A post picture or video that is still loading.
const ImageSkleton = ({ count = 1, style }) => {
  return Array(count).fill(0).map((_, index) => (
    <span key={index} className="sk sk-square sk-image sk-image-wide" style={style} aria-hidden="true" />
  ));
};

export default ImageSkleton;
