import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import api from '../../api/api';
import { showErrorToast } from '../../utils/toastUtils';
import FeedSetting from './FeedSetting';

jest.mock('../../api/api', () => ({ __esModule: true, default: { post: jest.fn(), get: jest.fn() } }));
jest.mock('../../utils/toastUtils', () => ({ showErrorToast: jest.fn(), showSuccessToast: jest.fn() }));

const prefs = (changes = {}) => ({
    order: 'ranked',
    topics: [
        { key: 'sports', label: 'Sports' },
        { key: 'food', label: 'Food' },
        { key: 'travel', label: 'Travel' },
    ],
    picked: ['food'],
    learned: [{ key: 'sports', label: 'Sports' }],
    snoozed: [{ _id: 'p1', fullName: 'Rahim Uddin', profilePic: '', until: '2027-01-17T10:00:00.000Z' }],
    hiddenCount: 2,
    ...changes,
});

const open = async (first = prefs()) => {
    api.get.mockResolvedValue({ status: 200, data: first });
    render(<FeedSetting />);
    await screen.findByRole('radio', { name: /best for you/i });
};

describe('Settings > Feed', () => {
    beforeEach(() => jest.clearAllMocks());

    it('shows the order, the picked topics, what was learned, who is snoozed and what is hidden', async () => {
        await open();
        expect(api.get).toHaveBeenCalledWith('/feed/preferences');
        expect(screen.getByRole('radio', { name: /best for you/i }).checked).toBe(true);
        expect(screen.getByRole('button', { name: 'Food' }).getAttribute('aria-pressed')).toBe('true');
        expect(screen.getByRole('button', { name: 'Travel' }).getAttribute('aria-pressed')).toBe('false');
        expect(screen.getByText(/your feed also thinks you like: Sports\./)).toBeTruthy();
        expect(screen.getByText('Rahim Uddin')).toBeTruthy();
        expect(screen.getByText('2 hidden posts')).toBeTruthy();
    });

    it('saves a topic the moment it is picked, sending the whole list', async () => {
        await open();
        api.post.mockResolvedValue({ status: 200, data: prefs({ picked: ['food', 'travel'] }) });
        fireEvent.click(screen.getByRole('button', { name: 'Travel' }));
        expect(screen.getByRole('button', { name: 'Travel' }).getAttribute('aria-pressed')).toBe('true');
        await screen.findByText('Saved');
        expect(api.post).toHaveBeenCalledWith('/feed/preferences', { topics: ['food', 'travel'] });

        api.post.mockResolvedValue({ status: 200, data: prefs({ picked: ['travel'] }) });
        fireEvent.click(screen.getByRole('button', { name: 'Food' }));
        await waitFor(() => expect(api.post).toHaveBeenLastCalledWith('/feed/preferences', { topics: ['travel'] }));
        await waitFor(() => expect(screen.getByRole('button', { name: 'Food' }).getAttribute('aria-pressed')).toBe('false'));
        await screen.findByText('Saved');
    });

    it('switches to newest first', async () => {
        await open();
        api.post.mockResolvedValue({ status: 200, data: prefs({ order: 'recent' }) });
        fireEvent.click(screen.getByRole('radio', { name: /newest first/i }));
        await waitFor(() => expect(api.post).toHaveBeenCalledWith('/feed/preferences', { order: 'recent' }));
        expect(screen.getByRole('radio', { name: /newest first/i }).checked).toBe(true);
        await screen.findByText('Saved');
    });

    it('puts the old choice back and says so when saving fails', async () => {
        await open();
        api.post.mockRejectedValue(new Error('offline'));
        fireEvent.click(screen.getByRole('button', { name: 'Travel' }));
        await waitFor(() => expect(showErrorToast).toHaveBeenCalled());
        expect(screen.getByRole('button', { name: 'Travel' }).getAttribute('aria-pressed')).toBe('false');
    });

    it('brings a snoozed person back', async () => {
        await open();
        api.post.mockResolvedValue({ status: 200, data: { ok: true } });
        fireEvent.click(screen.getByRole('button', { name: 'Show again' }));
        await waitFor(() => expect(screen.queryByText('Rahim Uddin')).toBeNull());
        expect(api.post).toHaveBeenCalledWith('/feed/feedback', { action: 'unsnooze', authorId: 'p1' });
        expect(screen.getByText(/Nobody is snoozed/)).toBeTruthy();
        await waitFor(() => expect(screen.getByRole('button', { name: 'Show them again' }).disabled).toBe(false));
    });

    it('shows hidden posts again, and has nothing to press when none are hidden', async () => {
        await open();
        api.post.mockResolvedValue({ status: 200, data: prefs({ hiddenCount: 0 }) });
        fireEvent.click(screen.getByRole('button', { name: 'Show them again' }));
        await waitFor(() => expect(api.post).toHaveBeenCalledWith('/feed/preferences', { showHidden: true }));
        await screen.findByText('No hidden posts');
        expect(screen.getByRole('button', { name: 'Show them again' }).disabled).toBe(true);
    });

    it('offers to try again when the settings cannot be loaded', async () => {
        api.get.mockRejectedValueOnce(new Error('offline'));
        render(<FeedSetting />);
        const again = await screen.findByRole('button', { name: 'Try again' });
        api.get.mockResolvedValue({ status: 200, data: prefs() });
        fireEvent.click(again);
        await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
        await screen.findByRole('radio', { name: /best for you/i });
    });
});
