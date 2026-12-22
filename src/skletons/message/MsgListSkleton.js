import React from 'react';
import '../skeleton.css';

const NAME_WIDTHS = ['46%', '58%', '40%', '52%', '64%', '44%'];
const TEXT_WIDTHS = ['78%', '62%', '86%', '54%', '70%', '90%'];

// Same row as a real conversation in the message list: the real classes give
// it the real padding, avatar size and line heights.
const MsgListSkleton = ({ count = 1 }) => {
    return Array(count).fill(0).map((_, index) => (
        <li key={index} className="modern-chat-item is-skeleton" aria-hidden="true">
            <div className="chat-item-content chat-card">
                <div className="avatar-section">
                    <div className="avatar-container">
                        <div className="user-profile-img-container">
                            <div className="user-profile-img" style={{ width: 40, height: 40 }}>
                                <span className="sk sk-circle sk-fill" />
                            </div>
                        </div>
                    </div>
                </div>
                <div className="chat-info">
                    <div className="chat-header">
                        <h3 className="contact-name sk-line" style={{ flex: 1 }}>
                            <span className="sk sk-text" style={{ width: NAME_WIDTHS[index % NAME_WIDTHS.length] }} />
                        </h3>
                        <div className="message-meta">
                            <span className="message-time sk-line">
                                <span className="sk sk-text" style={{ width: 26 }} />
                            </span>
                        </div>
                    </div>
                    <div className="last-message-preview">
                        <span className="message-text sk-line" style={{ flex: 1 }}>
                            <span className="sk sk-text" style={{ width: TEXT_WIDTHS[index % TEXT_WIDTHS.length] }} />
                        </span>
                    </div>
                </div>
            </div>
        </li>
    ));
};

export default MsgListSkleton;
