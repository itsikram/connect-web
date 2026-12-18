import React, { useEffect, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import './Settings.css';

const SETTINGS_NAV = [
    { to: '/settings/profile', label: 'Profile', hint: 'Name, username, work', icon: 'fa-user' },
    { to: '/settings/account', label: 'Account', hint: 'Email, password, locks', icon: 'fa-lock' },
    { to: '/settings/privacy', label: 'Privacy', hint: 'Who sees what', icon: 'fa-shield-alt' },
    { to: '/settings/feed', label: 'Feed', hint: 'Topics, order, snoozed people', icon: 'fa-stream' },
    { to: '/settings/notification', label: 'Notifications', hint: 'Alerts and emails', icon: 'fa-bell' },
    { to: '/settings/message', label: 'Chats', hint: 'Typing, face mode, background', icon: 'fa-comments' },
    { to: '/settings/preference', label: 'Display and sound', hint: 'Theme, language, ringtone', icon: 'fa-sliders-h' },
    { to: '/settings/permissions', label: 'Permissions', hint: 'Microphone, camera, location', icon: 'fa-key' },
    { to: '/settings/storage', label: 'Storage', hint: 'Google Drive, temporary files', icon: 'fa-hdd' },
];

// Pages opened from inside a section.
const SUB_PAGES = [
    { to: '/settings/expressions', label: 'Try face mode', parent: '/settings/message' },
];

// Same width as the phone layout in Settings.css.
const PHONE_QUERY = '(max-width: 991px)';

const useIsPhone = () => {
    const [isPhone, setIsPhone] = useState(() => Boolean(window.matchMedia?.(PHONE_QUERY)?.matches));
    useEffect(() => {
        const query = window.matchMedia?.(PHONE_QUERY);
        if (!query?.addEventListener) return undefined;
        const onChange = (event) => setIsPhone(event.matches);
        query.addEventListener('change', onChange);
        return () => query.removeEventListener('change', onChange);
    }, []);
    return isPhone;
};

// Wide screens show the list and the open section side by side. Phones show
// the list first, then one section at a time.
const Settings = () => {
    const { pathname } = useLocation();
    const isPhone = useIsPhone();
    const path = pathname.replace(/\/+$/, '');
    const isHome = path === '/settings';
    const subPage = SUB_PAGES.find((item) => item.to === path);
    const activeTo = isHome ? SETTINGS_NAV[0].to : subPage?.parent || path;
    const section = subPage || SETTINGS_NAV.find((item) => item.to === activeTo) || SETTINGS_NAV[0];

    // A new section starts at its top, not where the last one was scrolled to.
    useEffect(() => {
        window.scrollTo?.(0, 0);
    }, [path]);

    const showList = !isPhone || isHome;
    const showSection = !isPhone || !isHome;

    return (
        <div className="setting-page">
            <div className="settings-shell">
                <header className="settings-header">
                    <h1>{isPhone && !isHome ? section.label : 'Settings'}</h1>
                    {/* The app header already has a back arrow. */}
                    {isPhone && !isHome ? <Link className="settings-all" to="/settings">All settings</Link> : null}
                </header>

                <div className="settings-layout">
                    {showList ? (
                        <nav className="settings-nav" aria-label="Settings sections">
                            <ul>
                                {SETTINGS_NAV.map((item) => {
                                    const isActive = !isPhone && item.to === activeTo;
                                    return (
                                        <li key={item.to}>
                                            <Link
                                                to={item.to}
                                                className={isActive ? 'active' : undefined}
                                                aria-current={isActive ? 'page' : undefined}
                                            >
                                                <span className="settings-nav-icon" aria-hidden="true">
                                                    <i className={`fas ${item.icon}`}></i>
                                                </span>
                                                <span className="settings-nav-text">
                                                    {item.label}
                                                    <small>{item.hint}</small>
                                                </span>
                                                <i className="fas fa-chevron-right settings-nav-chevron" aria-hidden="true"></i>
                                            </Link>
                                        </li>
                                    );
                                })}
                            </ul>
                        </nav>
                    ) : null}

                    {showSection ? (
                        <main className="settings-content" aria-label={section.label}>
                            {!isPhone ? <h2 className="settings-section-title">{section.label}</h2> : null}
                            <Outlet />
                        </main>
                    ) : null}
                </div>
            </div>
        </div>
    );
};

export default Settings;
