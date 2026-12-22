import React from 'react';
import '../skeleton.css';
import { SkText } from '../parts';

const NAME_WIDTHS = [128, 96, 148, 112, 136, 104];

// Same row as a real connect on profile › connects (PFI).
const PfiSkleton = ({ count = 1 }) => {
    return Array(count).fill(0).map((_, index) => (
        <div key={index} className="connect-item is-skeleton" aria-hidden="true">
            <div className="connect-info">
                {/* An inert link: the real row styles its content through ".connect-info a". */}
                <a href="/" tabIndex={-1}>
                    <div className="connect-profilePic">
                        <span className="sk sk-square" style={{ width: 100, height: 100 }} />
                    </div>
                    <div className="connect-details">
                        <h4 className="connect-name sk-line">
                            <SkText width={NAME_WIDTHS[index % NAME_WIDTHS.length]} />
                        </h4>
                    </div>
                </a>
            </div>
            <div className="connect-options">
                <span className="sk sk-circle" style={{ width: 28, height: 28 }} />
            </div>
        </div>
    ));
};

export default PfiSkleton;
