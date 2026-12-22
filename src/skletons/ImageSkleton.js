import React from 'react';
import './skeleton.css';

// A picture that is still loading: one bone that fills the picture's box.
// Pass className to give it the box's shape (default: a square tile).
const ImageSkleton = ({ count = 1, className = 'sk-image-square', style }) => {
  return Array(count).fill(0).map((_, index) => (
    <span key={index} className={`sk sk-square sk-image ${className}`} style={style} aria-hidden="true" />
  ));
};

export default ImageSkleton;
