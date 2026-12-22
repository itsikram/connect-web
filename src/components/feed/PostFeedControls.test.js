import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import api from '../../api/api';
import CacheManager from '../../utils/cacheManager';
import { showErrorToast, showSuccessToast } from '../../utils/toastUtils';
import { usePostFeed } from './PostFeedControls';

jest.mock('../../api/api', () => ({ __esModule: true, default: { post: jest.fn(), get: jest.fn() } }));
jest.mock('../../utils/toastUtils', () => ({ showErrorToast: jest.fn(), showSuccessToast: jest.fn() }));
jest.mock('../../utils/cacheManager', () => ({ __esModule: true, default: { removeCachedPost: jest.fn() } }));
jest.mock('../modal/ModalContainer', () => ({ __esModule: true, default: ({ children }) => <div role="dialog">{children}</div> }));

const post = (changes = {}) => ({
    _id: 'post1',
    author: { _id: 'author1', fullName: 'Rahim Uddin' },
    feedContext: {
        reason: { kind: 'topic', label: 'Because you like posts about sports' },
        why: [
            { kind: 'topic', text: 'You like posts about sports.' },
            { kind: 'new', text: 'It was posted recently.' },
        ],
    },
    ...changes,
});

// The smallest post card: what Post.js does with the hook.
const Card = ({ data = post(), isAuth = false, onAction }) => {
    const feed = usePostFeed(data, { isAuth, onAction });
    return (
        <MemoryRouter>
            {feed.hiddenCard || (
                <div>
                    <p>the post</p>
                    {feed.reasonLine}
                    <ul>{feed.menuItems}</ul>
                    <button type="button" onClick={feed.hide}>x</button>
                </div>
            )}
            {feed.whyModal}
        </MemoryRouter>
    );
};

// Buttons on the card wait for the request before they can be pressed again.
const press = async (name) => {
    const button = await screen.findByRole('button', { name });
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
};

describe('feed controls on a post', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        api.post.mockResolvedValue({ status: 200, data: { ok: true } });
    });

    it('says on a suggested post why it is there', () => {
        render(<Card />);
        expect(screen.getByText('Because you like posts about sports')).toBeTruthy();
    });

    it('offers the feed choices on someone else\'s post only', () => {
        const { unmount } = render(<Card />);
        expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
            'Show more like this',
            'Show fewer like this',
            'Snooze Rahim for 30 days',
            'Why am I seeing this?',
        ]);
        unmount();
        render(<Card isAuth />);
        expect(screen.queryAllByRole('listitem')).toEqual([]);
    });

    it('a post from outside the feed has no "why" to ask about', () => {
        render(<Card data={post({ feedContext: undefined })} />);
        expect(screen.queryByText('Why am I seeing this?')).toBeNull();
        expect(screen.getByText('Show fewer like this')).toBeTruthy();
    });

    it('hides a post on the server and can undo it', async () => {
        const onAction = jest.fn();
        render(<Card onAction={onAction} />);
        fireEvent.click(screen.getByText('Show fewer like this'));
        expect(onAction).toHaveBeenCalled();
        expect(await screen.findByText('Post hidden.')).toBeTruthy();
        expect(screen.queryByText('the post')).toBeNull();
        expect(api.post).toHaveBeenCalledWith('/feed/feedback', { postId: 'post1', action: 'hide' });
        await waitFor(() => expect(CacheManager.removeCachedPost).toHaveBeenCalledWith('post1'));

        await press('Undo');
        expect(await screen.findByText('the post')).toBeTruthy();
        expect(api.post).toHaveBeenLastCalledWith('/feed/feedback', { postId: 'post1', action: 'undo' });
    });

    it('the X on the card hides it the same way', async () => {
        render(<Card />);
        fireEvent.click(screen.getByRole('button', { name: 'x' }));
        expect(await screen.findByText('Post hidden.')).toBeTruthy();
        await waitFor(() => expect(screen.getByRole('button', { name: 'Undo' }).disabled).toBe(false));
    });

    it('snoozes the author from a hidden post; undo goes back one step at a time', async () => {
        render(<Card />);
        fireEvent.click(screen.getByText('Show fewer like this'));
        await press('Snooze Rahim for 30 days');
        expect(await screen.findByText('Snoozed for 30 days.')).toBeTruthy();
        expect(api.post).toHaveBeenLastCalledWith('/feed/feedback', { postId: 'post1', action: 'snooze' });

        await press('Undo');
        expect(await screen.findByText('Post hidden.')).toBeTruthy();
        expect(api.post).toHaveBeenLastCalledWith('/feed/feedback', { action: 'unsnooze', authorId: 'author1' });

        await press('Undo');
        expect(await screen.findByText('the post')).toBeTruthy();
    });

    it('snoozing straight from the menu undoes back to the post', async () => {
        render(<Card />);
        fireEvent.click(screen.getByText('Snooze Rahim for 30 days'));
        expect(await screen.findByText('Snoozed for 30 days.')).toBeTruthy();
        await press('Undo');
        expect(await screen.findByText('the post')).toBeTruthy();
    });

    it('keeps the post and says so when the server cannot be reached', async () => {
        api.post.mockRejectedValue(new Error('offline'));
        render(<Card />);
        fireEvent.click(screen.getByText('Show fewer like this'));
        await waitFor(() => expect(showErrorToast).toHaveBeenCalled());
        expect(screen.getByText('the post')).toBeTruthy();
        expect(CacheManager.removeCachedPost).not.toHaveBeenCalled();
    });

    it('"Show more like this" is sent and confirmed, the post stays', async () => {
        render(<Card />);
        fireEvent.click(screen.getByText('Show more like this'));
        await waitFor(() => expect(showSuccessToast).toHaveBeenCalled());
        expect(api.post).toHaveBeenCalledWith('/feed/feedback', { postId: 'post1', action: 'more' });
        expect(screen.getByText('the post')).toBeTruthy();
    });

    it('"Why am I seeing this?" lists the reasons and links to the feed settings', async () => {
        render(<Card />);
        fireEvent.click(screen.getByText('Why am I seeing this?'));
        const dialog = screen.getByRole('dialog');
        expect(dialog.textContent).toContain('You like posts about sports.');
        expect(dialog.textContent).toContain('It was posted recently.');
        expect(screen.getByRole('link', { name: 'Feed settings' }).getAttribute('href')).toBe('/settings/feed');

        // Hiding from the dialog closes it and hides the post.
        fireEvent.click(screen.getByRole('button', { name: 'Show fewer like this' }));
        expect(await screen.findByText('Post hidden.')).toBeTruthy();
        expect(screen.queryByRole('dialog')).toBeNull();
        await waitFor(() => expect(screen.getByRole('button', { name: 'Undo' }).disabled).toBe(false));
    });
});

// The same hook on a card of the video feed (components/watch/Watch.js).
const video = (changes = {}) => ({
    _id: 'watch1',
    author: { _id: 'author1', fullName: 'Rahim Uddin' },
    feedContext: {
        reason: { kind: 'topic', label: 'Because you like videos about sports' },
        why: [{ kind: 'topic', text: 'You like videos about sports.' }],
    },
    ...changes,
});

const VideoCard = ({ data = video(), isAuth = false, onForget }) => {
    const feed = usePostFeed(data, { isAuth, video: true, onForget });
    return (
        <MemoryRouter>
            {feed.hiddenCard || (
                <div>
                    <p>the video</p>
                    {feed.reasonLine}
                    <ul>{feed.menuItems}</ul>
                    <button type="button" onClick={feed.hide}>x</button>
                </div>
            )}
            {feed.whyModal}
        </MemoryRouter>
    );
};

describe('feed controls on a video', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        api.post.mockResolvedValue({ status: 200, data: { ok: true } });
    });

    it('hides a video by its own id, and Undo brings it back', async () => {
        const onForget = jest.fn();
        render(<VideoCard onForget={onForget} />);
        expect(screen.getByText('Because you like videos about sports')).toBeTruthy();

        fireEvent.click(screen.getByText('Show fewer like this'));
        expect(await screen.findByText('Video hidden.')).toBeTruthy();
        expect(screen.getByText(/fewer videos like this/)).toBeTruthy();
        expect(screen.queryByText('the video')).toBeNull();
        expect(api.post).toHaveBeenCalledWith('/feed/feedback', { watchId: 'watch1', action: 'hide' });
        await waitFor(() => expect(onForget).toHaveBeenCalledWith('watch1'));
        // The remembered home feed is not touched for a video.
        expect(CacheManager.removeCachedPost).not.toHaveBeenCalled();

        await press('Undo');
        expect(await screen.findByText('the video')).toBeTruthy();
        expect(api.post).toHaveBeenLastCalledWith('/feed/feedback', { watchId: 'watch1', action: 'undo' });
    });

    it('asks for more videos like this one', async () => {
        render(<VideoCard />);
        fireEvent.click(screen.getByText('Show more like this'));
        await waitFor(() => expect(showSuccessToast).toHaveBeenCalledWith("Got it. You'll see more videos like this."));
        expect(api.post).toHaveBeenCalledWith('/feed/feedback', { watchId: 'watch1', action: 'more' });
    });

    it('snoozes the author from a video, and says videos', async () => {
        render(<VideoCard />);
        fireEvent.click(screen.getByText('Snooze Rahim for 30 days'));
        expect(await screen.findByText(/won't see videos from Rahim/)).toBeTruthy();
        expect(api.post).toHaveBeenCalledWith('/feed/feedback', { watchId: 'watch1', action: 'snooze' });
        await press('Undo');
        expect(api.post).toHaveBeenLastCalledWith('/feed/feedback', { action: 'unsnooze', authorId: 'author1' });
    });

    it('explains why a video is shown; the author of a video gets no controls', () => {
        const { unmount } = render(<VideoCard />);
        fireEvent.click(screen.getByText('Why am I seeing this?'));
        expect(screen.getAllByText("Why you're seeing this video").length).toBeGreaterThan(0);
        expect(screen.getByText('You like videos about sports.')).toBeTruthy();
        unmount();

        render(<VideoCard isAuth />);
        expect(screen.queryByText('Show fewer like this')).toBeNull();
    });
});
