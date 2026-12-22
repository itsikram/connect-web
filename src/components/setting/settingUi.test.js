import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import settingReducer from '../../services/reducers/setttingReducer';
import api from '../../api/api';
import { showErrorToast } from '../../utils/toastUtils';
import PrivacySetting from './PrivacySetting';
import NotificationSetting from './NotificationSetting';

jest.mock('../../api/api', () => ({ __esModule: true, default: { post: jest.fn(), get: jest.fn() } }));
jest.mock('../../utils/toastUtils', () => ({ showErrorToast: jest.fn(), showSuccessToast: jest.fn() }));

const open = (Page) => {
    const store = configureStore({ reducer: { setting: settingReducer }, middleware: (d) => d({ serializableCheck: false }) });
    render(<Provider store={store}><Page /></Provider>);
    return store;
};

describe('settings rows', () => {
    beforeEach(() => jest.clearAllMocks());

    it('saves a switch at once, sending only that setting', async () => {
        api.post.mockImplementation((url, body) => Promise.resolve({ status: 200, data: body }));
        const store = open(PrivacySetting);
        const before = store.getState().setting.isShareLocation;
        const postsBefore = store.getState().setting.postVisibility;

        fireEvent.click(screen.getByRole('switch', { name: /share my location/i }));

        expect(store.getState().setting.isShareLocation).toBe(!before);
        await screen.findByText('Saved');
        expect(api.post).toHaveBeenCalledWith('/setting/update', { isShareLocation: !before });
        // The short server answer must not reset the other settings.
        expect(store.getState().setting.postVisibility).toBe(postsBefore);
    });

    it('People nearby is off until chosen, and turning it on asks the browser for the location', async () => {
        const getCurrentPosition = jest.fn((ok) => ok({ coords: { latitude: 1, longitude: 2, accuracy: 9 } }));
        Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
        api.post.mockImplementation((url, body) =>
            Promise.resolve({ status: 200, data: { nearbyPeople: body.nearbyPeople ? 'on' : 'off' } }));
        const store = open(PrivacySetting);
        const row = screen.getByRole('switch', { name: 'People nearby' });
        expect(row).not.toBeChecked();

        fireEvent.click(row);

        expect(row).toBeChecked();
        expect(getCurrentPosition).toHaveBeenCalledTimes(1);
        await screen.findByText('Saved');
        expect(api.post).toHaveBeenCalledWith('/setting/update', { nearbyPeople: true });
        // The server's own word for it replaces the switch's true.
        expect(store.getState().setting.nearbyPeople).toBe('on');
        expect(row).toBeChecked();

        fireEvent.click(row);
        await waitFor(() => expect(store.getState().setting.nearbyPeople).toBe('off'));
        expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    });

    it('puts the old value back and says so when saving fails', async () => {
        jest.spyOn(console, 'error').mockImplementation(() => {});
        api.post.mockRejectedValue(new Error('offline'));
        const store = open(PrivacySetting);
        const before = store.getState().setting.postVisibility;

        fireEvent.change(screen.getByRole('combobox', { name: 'Who can see your posts' }), { target: { value: 'om' } });
        expect(store.getState().setting.postVisibility).toBe('om');

        await waitFor(() => expect(showErrorToast).toHaveBeenCalled());
        expect(store.getState().setting.postVisibility).toBe(before);
    });

    it('keeps the last choice when an earlier save answers late', async () => {
        const answers = [];
        api.post.mockImplementation((url, body) => new Promise((resolve) => {
            answers.push(() => resolve({ status: 200, data: body }));
        }));
        const store = open(PrivacySetting);
        const select = screen.getByRole('combobox', { name: 'Who can see your posts' });
        fireEvent.change(select, { target: { value: 'fof' } });
        fireEvent.change(select, { target: { value: 'om' } });

        await act(async () => { answers[1]?.(); answers[0](); });
        await act(async () => { answers[1]?.(); });
        expect(store.getState().setting.postVisibility).toBe('om');
    });

    it('goes back to the saved value when two quick changes both fail', async () => {
        jest.spyOn(console, 'error').mockImplementation(() => {});
        api.post.mockRejectedValue(new Error('offline'));
        const store = open(PrivacySetting);
        const before = store.getState().setting.postVisibility;
        const select = screen.getByRole('combobox', { name: 'Who can see your posts' });
        fireEvent.change(select, { target: { value: 'fof' } });
        fireEvent.change(select, { target: { value: 'om' } });
        await waitFor(() => expect(store.getState().setting.postVisibility).toBe(before));
    });

    it('opens and closes the help text, and ties it to its setting', () => {
        open(PrivacySetting);
        const control = screen.getByRole('switch', { name: /share my location/i });
        const tip = document.getElementById('isShareLocation-tip');
        expect(control.getAttribute('aria-describedby')).toContain(tip.id);
        expect(tip.hidden).toBe(true);

        const help = document.querySelector('[aria-controls="isShareLocation-tip"]');
        fireEvent.click(help);
        expect(tip.hidden).toBe(false);
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(tip.hidden).toBe(true);
    });

    it('offers only alerts that are really sent', () => {
        open(NotificationSetting);
        expect(screen.getAllByRole('switch').map((s) => s.id).sort()).toEqual([
            'connectRequestAccepted', 'connectRequestAcceptedEmail',
            'connectRequestReceived', 'connectRequestReceivedEmail',
            'newMessageReceived', 'newMessageReceivedEmail',
        ]);
    });
});
