// The video card of the Videos page with the feed's controls on it: the
// reason line, Show more / fewer, the X that hides, and watch time.
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import api from '../../api/api';
import WatchCacheManager from '../../utils/watchCacheManager';
import { flushWatchViews, resetWatchViews } from '../../utils/watchSeen';
import Watch from './Watch';

jest.mock('../../api/api', () => ({ __esModule: true, default: { post: jest.fn(), get: jest.fn() } }));
jest.mock('react-redux', () => ({
    useSelector: (pick) => pick({ profile: { _id: 'me', profilePic: '', user: { firstName: 'Me', surname: 'Myself' } } }),
    useDispatch: () => jest.fn(),
}));
jest.mock('../../common/socket', () => ({ __esModule: true, default: { emit: jest.fn(), on: jest.fn(), off: jest.fn() } }));
jest.mock('../../utils/toastUtils', () => ({ showErrorToast: jest.fn(), showSuccessToast: jest.fn() }));
jest.mock('../../utils/cacheManager', () => ({ __esModule: true, default: { removeCachedPost: jest.fn() } }));
jest.mock('../../utils/watchCacheManager', () => ({
    __esModule: true,
    default: { forgetWatch: jest.fn(), removeWatch: jest.fn(), updateWatch: jest.fn() },
}));
jest.mock('../../utils/useSavedVideos', () => ({ saveVideoFromUrl: jest.fn() }));
jest.mock('../../utils/useIsMobile', () => ({ __esModule: true, default: () => false }));
jest.mock('../../contexts/WatchPipContext', () => ({ useWatchPipOptional: () => null }));
jest.mock('../../utils/watchPipHelpers', () => ({ buildPipPayloadFromVideo: () => null, shouldAutoWatchPip: () => false }));
jest.mock('../../services/actions/postActions', () => ({ addPost: jest.fn() }));
jest.mock('react-moment', () => ({ __esModule: true, default: () => <span>just now</span> }));
jest.mock('../UserPP', () => ({ __esModule: true, default: () => <span>pp</span> }));
jest.mock('./WatchComment', () => ({ __esModule: true, default: () => <div>comments</div> }));
jest.mock('../post/ReactPicker', () => ({
    ReactPicker: () => null,
    PlacedReactIcons: () => null,
    CurrentReactIcon: () => null,
}));
jest.mock('../../skletons/watch/WatchSkeleton', () => ({ __esModule: true, default: () => null }));
jest.mock('../../skletons/ImageSkleton', () => ({ __esModule: true, default: () => null }));
jest.mock('../modal/ModalContainer', () => ({ __esModule: true, default: ({ children }) => <div role="dialog">{children}</div> }));
jest.mock('../post/OptionsDropdown', () => ({ __esModule: true, default: ({ children }) => <div>{children}</div> }));
// The player: only the <video> the card measures.
jest.mock('./WatchVideoPlayer', () => ({
    __esModule: true,
    default: ({ videoRef }) => <video data-testid="player" ref={videoRef} />,
}));

const watch = (changes = {}) => ({
    _id: 'watch1',
    caption: 'A cricket match',
    videoUrl: 'https://cdn.test/a.mp4',
    audience: 1,
    createdAt: new Date().toISOString(),
    author: { _id: 'author1', fullName: 'Rahim Uddin', user: { firstName: 'Rahim', surname: 'Uddin' } },
    reacts: [],
    shares: [],
    comments: [],
    feedContext: {
        reason: { kind: 'topic', label: 'Because you like videos about sports' },
        why: [{ kind: 'topic', text: 'You like videos about sports.' }],
    },
    ...changes,
});

const show = (data = watch()) =>
    render(
        <MemoryRouter>
            <Watch watch={data} />
        </MemoryRouter>,
    );

// A <video> as the card reads it: jsdom plays nothing by itself.
const playFor = (video, seconds, length = 40) => {
    let at = 0;
    Object.defineProperty(video, 'currentTime', { configurable: true, get: () => at });
    Object.defineProperty(video, 'duration', { configurable: true, get: () => length });
    Object.defineProperty(video, 'paused', { configurable: true, get: () => false });
    fireEvent(video, new Event('timeupdate'));
    for (let t = 0; t < seconds; t += 0.25) {
        at += 0.25;
        fireEvent(video, new Event('timeupdate'));
    }
};

describe('a video card on the Videos page', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        resetWatchViews();
        api.post.mockResolvedValue({ status: 200, data: { ok: true } });
    });

    it('says why the video is there and offers the feed choices', () => {
        show();
        expect(screen.getByText('Because you like videos about sports')).toBeTruthy();
        expect(screen.getByText('Show more like this')).toBeTruthy();
        expect(screen.getByText('Show fewer like this')).toBeTruthy();
        expect(screen.getByText('Snooze Rahim for 30 days')).toBeTruthy();
        expect(screen.getByText('Why am I seeing this?')).toBeTruthy();
        expect(screen.getByTestId('player')).toBeTruthy();
    });

    it('the X hides the video from the feed, with an Undo in its place', async () => {
        const { container } = show();
        fireEvent.click(container.querySelector('.watch-close'));
        expect(await screen.findByText('Video hidden.')).toBeTruthy();
        expect(screen.queryByTestId('player')).toBeNull();
        expect(api.post).toHaveBeenCalledWith('/feed/feedback', { watchId: 'watch1', action: 'hide' });
        await waitFor(() => expect(WatchCacheManager.forgetWatch).toHaveBeenCalledWith('me', 'watch1'));

        const undo = screen.getByRole('button', { name: 'Undo' });
        await waitFor(() => expect(undo.disabled).toBe(false));
        fireEvent.click(undo);
        expect(await screen.findByTestId('player')).toBeTruthy();
        expect(api.post).toHaveBeenLastCalledWith('/feed/feedback', { watchId: 'watch1', action: 'undo' });
    });

    it('the author sees their own menu and none of the feed choices', () => {
        show(watch({ author: { _id: 'me', fullName: 'Me Myself', user: { firstName: 'Me', surname: 'Myself' } } }));
        expect(screen.getByText('Delete Video')).toBeTruthy();
        expect(screen.queryByText('Show fewer like this')).toBeNull();
    });

    it('tells the server how much of the video was played, when it is paused', async () => {
        show();
        const video = screen.getByTestId('player');
        playFor(video, 10);
        fireEvent(video, new Event('pause'));
        await act(async () => {
            await flushWatchViews();
        });
        expect(api.post).toHaveBeenCalledWith('/feed/watch-seen', {
            views: [{ watchId: 'watch1', seconds: 10, percent: 25 }],
        });
    });

    it('sends no watch time for the author\'s own video', async () => {
        show(watch({ author: { _id: 'me', fullName: 'Me Myself', user: { firstName: 'Me', surname: 'Myself' } } }));
        const video = screen.getByTestId('player');
        playFor(video, 10);
        fireEvent(video, new Event('pause'));
        await act(async () => {
            await flushWatchViews();
        });
        expect(api.post).not.toHaveBeenCalledWith('/feed/watch-seen', expect.anything());
    });
});
