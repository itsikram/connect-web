import React from 'react';
import { useSelector } from 'react-redux';
import { applyThemeMode } from '../../utils/applyThemeMode';
import { ChoiceRow, SettingCard, useSettingSaver } from './settingUi';
import SoundSetting from './SoundSetting';

const PreferenceSetting = () => {
    const settings = useSelector((state) => state.setting);
    const { save, statusOf } = useSettingSaver();
    const themeMode = settings.themeMode || 'dark';

    const changeTheme = async (next) => {
        applyThemeMode(next);
        if (!(await save({ themeMode: next }))) applyThemeMode(themeMode);
    };

    return (
        <SettingCard>
            <ChoiceRow
                id="themeMode"
                label="Theme"
                tip="Automatic follows your phone or computer, so Connect turns dark when your device does."
                value={themeMode}
                status={statusOf('themeMode')}
                options={[
                    { value: 'default', label: 'Automatic', icon: 'fa-adjust' },
                    { value: 'light', label: 'Light', icon: 'fa-sun' },
                    { value: 'dark', label: 'Dark', icon: 'fa-moon' },
                ]}
                onChange={changeTheme}
            />
            <ChoiceRow
                id="language"
                label="Voice language"
                tip="The language Connect listens for in voice typing and the AI assistant. Menus stay in English."
                value={settings.language || 'eng'}
                status={statusOf('language')}
                options={[
                    { value: 'eng', label: 'English' },
                    { value: 'bn', label: 'বাংলা' },
                ]}
                onChange={(language) => save({ language })}
            />
            <SoundSetting />
        </SettingCard>
    );
};

export default PreferenceSetting;
