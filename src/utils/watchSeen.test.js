import api from '../api/api';
import { createPlayMeter, flushWatchViews, reportWatchView, resetWatchViews } from './watchSeen';

jest.mock('../api/api', () => ({ __esModule: true, default: { post: jest.fn() } }));

// A <video> as the meter reads it.
const player = (duration = 100) => ({ currentTime: 0, duration, paused: false, seeking: false });
const play = (meter, video, seconds, step = 0.25) => {
    for (let t = 0; t < seconds; t += step) {
        video.currentTime += step;
        meter.tick(video);
    }
};

describe('how much of a video was played', () => {
    it('counts seconds that really played', () => {
        const meter = createPlayMeter();
        const video = player(40);
        meter.tick(video);
        play(meter, video, 10);
        const view = meter.take();
        expect(Math.round(view.seconds)).toBe(10);
        expect(Math.round(view.percent)).toBe(25);
    });

    it('does not count a jump forward as watching, but knows how far the person got', () => {
        const meter = createPlayMeter();
        const video = player(100);
        meter.tick(video);
        play(meter, video, 4);
        video.currentTime = 90; // dragged the bar
        meter.tick(video);
        play(meter, video, 2);
        const view = meter.take();
        expect(Math.round(view.seconds)).toBe(6);
        expect(Math.round(view.percent)).toBe(92);
    });

    it('counts nothing while paused, and reports nothing twice', () => {
        const meter = createPlayMeter();
        const video = player(100);
        meter.tick(video);
        video.paused = true;
        play(meter, video, 5);
        expect(meter.take()).toBeNull();

        video.paused = false;
        play(meter, video, 3);
        expect(Math.round(meter.take().seconds)).toBe(3);
        expect(meter.take()).toBeNull();
        play(meter, video, 2);
        expect(Math.round(meter.take().seconds)).toBe(5);
    });

    it('a live stream has no length: seconds only', () => {
        const meter = createPlayMeter();
        const video = player(Infinity);
        meter.tick(video);
        play(meter, video, 3);
        expect(meter.take()).toEqual({ seconds: expect.any(Number), percent: 0 });
    });
});

describe('sending watch time', () => {
    beforeEach(() => {
        jest.useFakeTimers();
        jest.clearAllMocks();
        resetWatchViews();
        api.post.mockResolvedValue({ status: 200 });
    });
    afterEach(() => jest.useRealTimers());

    it('waits and sends several videos in one request, the best numbers of each', () => {
        reportWatchView({ watchId: 'a', seconds: 3.4, percent: 10 });
        reportWatchView({ watchId: 'b', seconds: 20, percent: 80.2 });
        reportWatchView({ watchId: 'a', seconds: 9, percent: 30 });
        reportWatchView({ watchId: 'a', seconds: 2, percent: 5 });
        expect(api.post).not.toHaveBeenCalled();

        jest.advanceTimersByTime(8000);
        expect(api.post).toHaveBeenCalledTimes(1);
        expect(api.post).toHaveBeenCalledWith('/feed/watch-seen', {
            views: [
                { watchId: 'a', seconds: 9, percent: 30 },
                { watchId: 'b', seconds: 20, percent: 80 },
            ],
        });

        // Nothing left to send.
        jest.advanceTimersByTime(20000);
        expect(api.post).toHaveBeenCalledTimes(1);
    });

    it('sends at once when five videos are waiting', () => {
        ['a', 'b', 'c', 'd'].forEach((watchId) => reportWatchView({ watchId, seconds: 5, percent: 50 }));
        expect(api.post).not.toHaveBeenCalled();
        reportWatchView({ watchId: 'e', seconds: 5, percent: 50 });
        expect(api.post).toHaveBeenCalledTimes(1);
        expect(api.post.mock.calls[0][1].views).toHaveLength(5);
    });

    it('ignores a video that never played, and a failed request breaks nothing', async () => {
        reportWatchView({ watchId: 'a', seconds: 0.2, percent: 1 });
        reportWatchView({ seconds: 30, percent: 90 });
        await flushWatchViews();
        expect(api.post).not.toHaveBeenCalled();

        api.post.mockRejectedValue(new Error('offline'));
        reportWatchView({ watchId: 'a', seconds: 12, percent: 100 });
        await expect(flushWatchViews()).resolves.toBeUndefined();
    });
});
