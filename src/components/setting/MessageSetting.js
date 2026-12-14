import React, { useCallback, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSelector, useDispatch, useStore } from 'react-redux';
import { loadSettings } from '../../services/actions/settingsActions';
import api from '../../api/api';
import { showSuccessToast, showErrorToast } from '../../utils/toastUtils';
import defaultChatBackground from '../../assets/images/default-chat-bg.svg';
import { SettingCard, SettingRow, SwitchRow, useSettingSaver } from './settingUi';

const MAX_BACKGROUND_BYTES = 5 * 1024 * 1024;

const MessageSetting = () => {
    const dispatch = useDispatch();
    const store = useStore();
    const settings = useSelector((state) => state.setting);
    const { save, statusOf } = useSettingSaver();
    const [isUploading, setIsUploading] = useState(false);
    const fileInputRef = useRef(null);

    const handleBackgroundChange = useCallback(async (event) => {
        const input = event.currentTarget;
        const file = input.files?.[0];
        if (!file) return;
        // Lets the same picture be picked again later.
        const reset = () => { input.value = ''; };

        if (!file.type.startsWith('image/')) {
            showErrorToast('Please choose a picture');
            reset();
            return;
        }
        if (file.size > MAX_BACKGROUND_BYTES) {
            showErrorToast('That picture is over 5 MB. Please choose a smaller one.');
            reset();
            return;
        }

        setIsUploading(true);
        try {
            const formData = new FormData();
            formData.append('chatBackground', file);
            const res = await api.post('setting/update', formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            if (res.status !== 200) throw new Error('Unexpected response');
            dispatch(loadSettings({ ...store.getState().setting, chatBackground: res.data.chatBackground }));
            showSuccessToast('Chat background changed');
        } catch (error) {
            console.error('Error uploading background:', error);
            showErrorToast(error?.response?.data?.message || "The picture didn't upload. Please try again.");
        } finally {
            setIsUploading(false);
            reset();
        }
    }, [dispatch, store]);

    return (
        <>
            <SettingCard title="In a chat">
                <SwitchRow
                    id="showTyping"
                    label="Show when I'm typing"
                    tip="The other person sees that you are typing before you send your message."
                    checked={settings.showIsTyping === true}
                    status={statusOf('showIsTyping')}
                    onChange={(showIsTyping) => save({ showIsTyping })}
                />
                <SwitchRow
                    id="shareEmotionCheck"
                    label="Face mode"
                    tip="While a chat is open, your camera reads your expression. The other person sees only the mood, like Smiling, never your camera."
                    checked={settings.isShareEmotion === true}
                    status={statusOf('isShareEmotion')}
                    onChange={(isShareEmotion) => save({ isShareEmotion })}
                />
                <Link className="set-link" to="/settings/expressions">
                    Try face mode on your camera
                    <i className="fas fa-chevron-right" aria-hidden="true"></i>
                </Link>
            </SettingCard>

            <SettingCard title="Look">
                <SettingRow
                    inputId="chatBackground"
                    label="Chat background"
                    tip="The picture behind your messages in every chat, seen only by you. Up to 5 MB. One chat can have its own from that chat's User info."
                    status={isUploading ? 'saving' : statusOf('chatBackground')}
                    plain
                    stacked
                >
                    <img
                        className="set-bg-preview"
                        src={settings.chatBackground || defaultChatBackground}
                        alt={settings.chatBackground ? 'Your chat background' : 'Default chat background'}
                    />
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        id="chatBackground"
                        className="set-file"
                        onChange={handleBackgroundChange}
                        tabIndex={-1}
                        aria-hidden="true"
                    />
                    <span className="set-btn-group">
                        <button
                            type="button"
                            className="set-btn"
                            aria-describedby="chatBackground-tip"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={isUploading}
                        >
                            Choose picture
                        </button>
                        {settings.chatBackground ? (
                            <button
                                type="button"
                                className="set-btn"
                                onClick={() => save({ chatBackground: null })}
                                disabled={isUploading}
                            >
                                Use default
                            </button>
                        ) : null}
                    </span>
                </SettingRow>
            </SettingCard>
        </>
    );
};

export default MessageSetting;
