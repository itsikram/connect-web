import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';

const mockDetector = { options: null, stop: null };
jest.mock('../../utils/onDeviceExpressions', () => ({
    startOnDeviceExpressionDetection: jest.fn(),
}));

// eslint-disable-next-line import/first
import ExpressionTestSetting from './ExpressionTestSetting';
// eslint-disable-next-line import/first
import { startOnDeviceExpressionDetection } from '../../utils/onDeviceExpressions';

jest.setTimeout(30000);

const track = { stop: null };
// getUserMedia, play() and the detector start resolve one after another.
const flush = () => act(async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
});

beforeEach(() => {
    jest.useFakeTimers();
    mockDetector.options = null;
    mockDetector.stop = jest.fn();
    // CRA resets mock implementations before each test.
    startOnDeviceExpressionDetection.mockImplementation(async (video, options) => {
        mockDetector.options = options;
        return { stop: mockDetector.stop };
    });
    track.stop = jest.fn();
    Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: { getUserMedia: jest.fn(async () => ({ getTracks: () => [track] })) },
    });
    HTMLMediaElement.prototype.play = jest.fn(async () => {});
    HTMLCanvasElement.prototype.getContext = jest.fn(() => ({ clearRect() {}, beginPath() {}, arc() {}, fill() {} }));
});

afterEach(() => {
    jest.useRealTimers();
});

const frame = (overrides = {}) => ({
    result: { label: 'Smiling', expression: 'none', emoji: '😄', confidence: 0.7, changed: false, face: true },
    inspect: {
        face: true,
        reliable: true,
        emotion: 'Smiling',
        scores: { Smiling: 0.7, Surprised: 0, Fear: 0, Angry: 0, Sad: 0, Disgust: 0 },
        features: { smile: 0.7 },
        speaking: false,
        laughing: false,
        jawTransitions: 0,
        jawAmplitude: 0,
        candidate: 'Smiling',
        candidateExpression: 'none',
        pendingMs: 0,
    },
    landmarks: null,
    blendshapes: {},
    ms: 21,
    at: performance.now(),
    delegate: 'GPU',
    width: 640,
    height: 480,
    ...overrides,
});

test('runs the on-device detector and shows what it sees, then releases the camera', async () => {
    const { unmount } = render(<ExpressionTestSetting />);
    expect(screen.getByText('Not running')).toBeInTheDocument();

    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Start test' }));
    });
    await flush();
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith(
        expect.objectContaining({ audio: false }),
    );
    expect(mockDetector.options).toBeTruthy();

    await act(async () => {
        mockDetector.options.onFrame(frame());
        mockDetector.options.onChange({ label: 'Smiling', expression: 'none', emoji: '😄', confidence: 0.7 });
        jest.advanceTimersByTime(200);
    });
    expect(screen.getAllByText(/Smiling/).length).toBeGreaterThan(1);
    expect(screen.getByText('Face found · confidence 70%')).toBeInTheDocument();
    expect(screen.getByText('GPU')).toBeInTheDocument();
    expect(screen.getByText('first')).toBeInTheDocument();

    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Stop test' }));
    });
    expect(mockDetector.stop).toHaveBeenCalled();
    expect(track.stop).toHaveBeenCalled();
    unmount();
});

test('explains a camera that is not allowed', async () => {
    navigator.mediaDevices.getUserMedia = jest.fn(async () => {
        const error = new Error('Permission denied');
        error.name = 'NotAllowedError';
        throw error;
    });
    render(<ExpressionTestSetting />);
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Start test' }));
    });
    await flush();
    expect(screen.getByRole('button', { name: 'Start test' })).toBeInTheDocument();
    expect(document.querySelector('.expr-banner.bad')).not.toBeNull();
});
