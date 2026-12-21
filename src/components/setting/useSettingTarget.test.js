// Every setting the header search offers must exist on its settings page:
// opening its link scrolls to the row and lights it up.
import React from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { buildAppSearchItems } from '../../constants/appSearchIndex';
import Settings from '../../pages/Settings';
import AccountSetting from './AccountSetting';
import FeedSetting from './FeedSetting';
import MessageSetting from './MessageSetting';
import NotificationSetting from './NotificationSetting';
import PermissionsSetting from './PermissionsSetting';
import PreferenceSetting from './PreferenceSetting';
import PrivacySetting from './PrivacySetting';
import ProfileSetting from './ProfileSetting';
import StorageSetting from './StorageSetting';

const mockState = { profile: { _id: 'p1', user: { email: 'ann@example.com' } }, setting: {} };
jest.mock('react-redux', () => ({
    useDispatch: () => jest.fn(),
    useStore: () => ({ getState: () => mockState }),
    useSelector: (pick) => pick(mockState),
}));
const mockAnswers = {
    '/feed/preferences': { order: 'ranked', topics: [], picked: [], learned: [], snoozed: [], hiddenCount: 0 },
    '/personal-drive': { available: true, connected: false },
};
jest.mock('../../api/api', () => ({
    __esModule: true,
    default: { get: async (url) => ({ status: 200, data: mockAnswers[url] || {} }), post: async () => ({ status: 200, data: {} }) },
    invalidateGetCache: jest.fn(),
}));
jest.mock('../../utils/toastUtils', () => ({ showSuccessToast: jest.fn(), showErrorToast: jest.fn(), showInfoToast: jest.fn() }));
jest.mock('../../services/webNotificationService', () => ({ __esModule: true, default: {} }));
jest.mock('../../services/accountSessions', () => ({ refreshAccountSummaries: jest.fn() }));
jest.mock('../../utils/audioPreloader', () => ({ __esModule: true, default: { getRingtone: () => null } }));
jest.mock('../accounts/useOpenAccount', () => ({ ADD_ACCOUNT_PATH: '/login', useOpenAccount: () => () => {} }));
jest.mock('../face/FaceCapture', () => () => null);
jest.mock('../../contexts/AuthContext', () => ({
    AuthContext: require('react').createContext({ user: {}, updateUser: () => {}, logout: () => {} }),
}));

const PAGES = {
    profile: ProfileSetting,
    account: AccountSetting,
    privacy: PrivacySetting,
    feed: FeedSetting,
    notification: NotificationSetting,
    message: MessageSetting,
    preference: PreferenceSetting,
    permissions: PermissionsSetting,
    storage: StorageSetting,
};

const open = async (url) => {
    await act(async () => {
        render(
            <MemoryRouter initialEntries={[url]}>
                <Routes>
                    <Route path="/settings" element={<Settings />}>
                        {Object.entries(PAGES).map(([path, Page]) => <Route key={path} path={path} element={<Page />} />)}
                    </Route>
                </Routes>
            </MemoryRouter>,
        );
    });
};
const lit = () => document.querySelectorAll('[data-found="true"]');

beforeAll(() => {
    window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
    window.scrollTo = () => {};
});

const settings = buildAppSearchItems(() => '/').filter((item) => item.kind === 'Setting');

test.each(settings.map((item) => [item.url, item.label]))('%s (%s)', async (url) => {
    const scrolled = jest.spyOn(window.HTMLElement.prototype, 'scrollIntoView');
    await open(url);
    await waitFor(() => expect(lit()).toHaveLength(1));
    expect(scrolled.mock.instances).toContain(lit()[0]);
    expect(document.activeElement).toBe(lit()[0]);
    scrolled.mockRestore();
});

test('a link to something that is not there just opens the page', async () => {
    await open('/settings/privacy#%E0%A4%A');
    expect(lit()).toHaveLength(0);
    cleanup();
    await open('/settings/privacy#nothing');
    expect(lit()).toHaveLength(0);
});
