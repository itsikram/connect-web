import React from 'react';
import { useSelector } from 'react-redux';
import { ChoiceRow, SelectRow, SettingCard, SwitchRow, useSettingSaver } from './settingUi';

const PrivacySetting = () => {
    const settings = useSelector((state) => state.setting);
    const { save, statusOf } = useSettingSaver();

    return (
        <SettingCard>
            <SelectRow
                id="postVisibility"
                label="Who can see your posts"
                tip="Covers your posts, videos and stories, old ones too. Each post's own audience still applies on top. Anything other than Everyone also keeps your profile out of Google."
                value={settings.postVisibility || 'public'}
                status={statusOf('postVisibility')}
                options={[
                    { value: 'public', label: 'Everyone' },
                    { value: 'fof', label: 'Connects and their connects' },
                    { value: 'om', label: 'Only me' },
                ]}
                onChange={(postVisibility) => save({ postVisibility })}
            />
            <SelectRow
                id="connectRequestVisibility"
                label="Who can send you connect requests"
                tip="People outside your choice see a message that you aren't accepting requests from them."
                value={settings.connectRequestVisibility || 'public'}
                status={statusOf('connectRequestVisibility')}
                options={[
                    { value: 'public', label: 'Everyone' },
                    { value: 'fof', label: 'Connects of your connects' },
                    { value: 'om', label: 'No one' },
                ]}
                onChange={(connectRequestVisibility) => save({ connectRequestVisibility })}
            />
            <SwitchRow
                id="isShareLocation"
                label="Share my location"
                tip="Your connects can see where you are in the chat info and on nearby places. Turn it off to hide it from everyone."
                checked={settings.isShareLocation !== false}
                status={statusOf('isShareLocation')}
                onChange={(isShareLocation) => save({ isShareLocation })}
            />
            <ChoiceRow
                id="callRecordingRequests"
                label="Call recording requests"
                tip="When someone in a call taps Record, you're asked first, and you both see a badge while it records. Always decline says no for you every time, without asking. Recordings stay on the device of the person who recorded."
                value={settings.callRecordingRequests === 'decline' ? 'decline' : 'ask'}
                status={statusOf('callRecordingRequests')}
                options={[
                    { value: 'ask', label: 'Ask me' },
                    { value: 'decline', label: 'Always decline' },
                ]}
                onChange={(callRecordingRequests) => save({ callRecordingRequests })}
            />
        </SettingCard>
    );
};

export default PrivacySetting;
