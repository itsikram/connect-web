import React from "react";
import "../skeleton.css";
import { SkText } from "../parts";

const NAME_WIDTHS = ["68%", "78%", "58%", "72%"];

// Same card as a real person in the connects grids (CGI).
const CgiSkleton = ({ count = 8 }) => {
    return Array(count)
        .fill(0)
        .map((_, index) => (
            <div
                className="connect-grid-item fgi-skeleton is-skeleton"
                key={index}
                aria-hidden="true"
            >
                <div className="profile-picture sk sk-square fgi-skeleton-photo" />
                <div className="grid-body">
                    {/* Same boxes as the real card: a block link around the name, then two buttons. */}
                    <span className="fgi-skeleton-name">
                        <h5 className="profile-name">
                            <SkText width={NAME_WIDTHS[index % NAME_WIDTHS.length]} />
                        </h5>
                    </span>
                    <div className="primary-button button sk fgi-skeleton-btn">{"\u00a0"}</div>
                    <div className="button sk fgi-skeleton-btn">{"\u00a0"}</div>
                </div>
            </div>
        ));
};

export default CgiSkleton;
