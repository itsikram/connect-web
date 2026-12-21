import React, { useCallback, useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import api from '../../api/api';
import { showSuccessToast, showErrorToast } from '../../utils/toastUtils';
import { queryPermission, watchPermission } from '../../utils/mediaPermissions';
import webNotificationService from '../../services/webNotificationService';
import { SettingCard, SettingRow, SwitchRow, useSettingSaver } from './settingUi';

const ALERTS = [
    {
        key: 'newMessageReceived',
        label: 'New messages',
        tip: 'An alert on your phone or computer when someone sends you a message. Calls always ring, even with this off.',
        fallback: true,
    },
    {
        key: 'connectRequestReceived',
        label: 'Connect requests',
        tip: 'An alert when someone asks to connect with you.',
        fallback: true,
    },
    {
        key: 'connectRequestAccepted',
        label: 'Accepted requests',
        tip: 'An alert when someone accepts your connect request.',
        fallback: true,
    },
];

const EMAILS = [
    {
        key: 'newMessageReceivedEmail',
        label: 'Unread messages',
        tip: 'One email when messages have been waiting unread for a while, not one for every message.',
    },
    {
        key: 'connectRequestReceivedEmail',
        label: 'Connect requests',
        tip: 'An email when someone asks to connect with you.',
    },
    {
        key: 'connectRequestAcceptedEmail',
        label: 'Accepted requests',
        tip: 'An email when someone accepts your connect request.',
    },
];

const NotificationSetting = () => {
    const settings = useSelector((state) => state.setting);
    const profileId = useSelector((state) => state.profile?._id);
    const { save, statusOf } = useSettingSaver();
    const [permission, setPermission] = useState('');
    const [isEnabling, setIsEnabling] = useState(false);
    const [isUnregistering, setIsUnregistering] = useState(false);

    useEffect(() => {
        let alive = true;
        const check = () => queryPermission('notifications').then((state) => alive && setPermission(state));
        check();
        const unwatch = watchPermission('notifications', check);
        window.addEventListener('focus', check);
        return () => {
            alive = false;
            unwatch?.();
            window.removeEventListener('focus', check);
        };
    }, []);

    const turnOnHere = async () => {
        setIsEnabling(true);
        try {
            await webNotificationService.enableBackgroundNotifications(profileId, api);
            showSuccessToast('Notifications are on for this device');
        } catch (error) {
            showErrorToast(error?.message || 'Notifications could not be turned on');
        } finally {
            setIsEnabling(false);
            setPermission(await queryPermission('notifications'));
        }
    };

    const signOutOtherDevices = useCallback(async () => {
        const confirmed = window.confirm(
            'Stop notifications on all your other browsers and phones? This one keeps getting them.'
        );
        if (!confirmed) return;

        setIsUnregistering(true);
        try {
            await api.post('/web-notification/unregister-all-browsers');
            await api.post('/notification/token/unregister-all-others', { currentToken: '' });
            // The calls above clear every browser, including this one; add this one back.
            if (profileId) {
                await webNotificationService.registerBrowserId(profileId, api).catch(() => {});
            }
            showSuccessToast('Your other devices no longer get notifications');
        } catch (error) {
            console.error('Failed to unregister devices', error);
            showErrorToast("That didn't work. Check your connection and try again.");
        } finally {
            setIsUnregistering(false);
        }
    }, [profileId]);

    const renderSwitch = ({ key, label, tip, fallback = false }) => (
        <SwitchRow
            key={key}
            id={key}
            label={label}
            tip={tip}
            checked={settings[key] ?? fallback}
            status={statusOf(key)}
            onChange={(checked) => save({ [key]: checked })}
        />
    );

    return (
        <>
            {permission && permission !== 'granted' ? (
                <div className="set-banner">
                    <p>
                        {permission === 'denied'
                            ? 'This browser is blocking notifications from Connect. See Permissions to allow them.'
                            : permission === 'unsupported'
                                ? "This browser can't show notifications. On iPhone, open Connect from your Home Screen."
                                : 'Notifications are off on this device.'}
                    </p>
                    {permission === 'prompt' || permission === 'unknown' ? (
                        <button type="button" className="set-btn primary" onClick={turnOnHere} disabled={isEnabling}>
                            {isEnabling ? 'Asking…' : 'Turn on'}
                        </button>
                    ) : null}
                </div>
            ) : null}

            <SettingCard title="Alerts">{ALERTS.map(renderSwitch)}</SettingCard>
            <SettingCard id="emailsCard" title="Emails">{EMAILS.map(renderSwitch)}</SettingCard>
            <SettingCard title="Devices">
                <SettingRow
                    inputId="otherDevices"
                    label="Other devices"
                    tip="Useful after you sold or lost a phone, or signed in on someone else's computer. Those devices get alerts again only when Connect is opened there."
                    plain
                >
                    <button
                        type="button"
                        className="set-btn"
                        aria-describedby="otherDevices-tip"
                        onClick={signOutOtherDevices}
                        disabled={isUnregistering}
                    >
                        {isUnregistering ? 'Stopping…' : 'Stop alerts there'}
                    </button>
                </SettingRow>
            </SettingCard>
        </>
    );
};

export default NotificationSetting;
