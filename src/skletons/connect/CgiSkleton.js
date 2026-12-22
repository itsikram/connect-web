import React from "react";
import "../skeleton.css";
import "../../components/connect/PeopleCard.css";
import { SkText } from "../parts";

const NAME_WIDTHS = ["62%", "74%", "54%", "68%"];

// Same row as a real person in the connects lists (CGI).
const CgiSkleton = ({ count = 8 }) => {
    return Array(count)
        .fill(0)
        .map((_, index) => (
            <div className="person-card is-skeleton" key={index} aria-hidden="true">
                <span className="person-card__avatar">
                    <span className="person-card__photo sk" />
                </span>
                <div className="person-card__info">
                    <span className="person-card__name">
                        <SkText width={NAME_WIDTHS[index % NAME_WIDTHS.length]} />
                    </span>
                    <span className="person-card__status">
                        <SkText width="40%" />
                    </span>
                </div>
                <div className="person-card__actions">
                    <span className="pc-btn sk">{"\u00a0"}</span>
                </div>
            </div>
        ));
};

export default CgiSkleton;
