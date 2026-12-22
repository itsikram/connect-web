import React from 'react';
import '../skeleton.css';

const NAME_WIDTHS = ['62%', '48%', '70%', '54%', '66%', '44%'];

// Same row as a real contact in the right sidebar.
const RsMenuItemSkleton = ({ count = 1 }) => {
    return Array(count).fill(0).map((_, index) => (
        <li key={index} aria-hidden="true">
            <div className="rs-nav-menu-item is-skeleton">
                <div className="rs-profile-img-container">
                    <div className="rs-profile-img">
                        <span className="sk sk-circle sk-fill" />
                    </div>
                </div>
                <div className="rs-text user-name sk-line" style={{ flex: 1 }}>
                    <span className="sk sk-text" style={{ width: NAME_WIDTHS[index % NAME_WIDTHS.length] }} />
                </div>
            </div>
        </li>
    ));
};

export default RsMenuItemSkleton;
