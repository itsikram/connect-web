// Connecting from a profile page: people get a request, the official account
// is connected at once.
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { createStore } from 'redux';
import ProfileButtons from './ProfileButtons';
import api from '../../api/api';

jest.mock('../../api/api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }), { virtual: true });
jest.mock('../story/CreateStoryModal', () => () => null);
jest.mock('../modal/ReportModal', () => () => null);
jest.mock('../RelationshipPickerModal', () => ({ open, onSubmit }) =>
    open ? <button className="pick" onClick={() => onSubmit(['Friend'])}>pick</button> : null);
jest.mock('../../utils/toastUtils', () => ({ showErrorToast: jest.fn() }));
jest.mock('../../services/actions/profileActions', () => ({ getProfileSuccess: (profile) => ({ type: 'PROFILE', profile }) }));

global.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let box;
const show = async (profileData) => {
    const store = createStore(
        (state, action) => (action.type === 'PROFILE' ? { profile: action.profile } : state),
        { profile: { _id: 'me', fullName: 'Me', connects: [] } },
    );
    const Page = () => {
        const [, refresh] = React.useState(0);
        React.useEffect(() => store.subscribe(() => refresh((n) => n + 1)), []);
        const isConnect = store.getState().profile.connects.includes(profileData._id);
        return <ProfileButtons profileData={profileData} isAuth={false} isConnect={isConnect} />;
    };
    box = document.body.appendChild(document.createElement('div'));
    root = createRoot(box);
    await act(async () => { root.render(<Provider store={store}><Page /></Provider>); });
    return store;
};
const click = (selector) => act(async () => { box.querySelector(selector).click(); });

beforeEach(() => {
    api.get.mockReset().mockResolvedValue({ data: { connected: false, outgoing: false, incoming: false } });
    api.post.mockReset();
});
afterEach(() => { act(() => root.unmount()); box.remove(); });

test('the official account is connected in one tap, with nothing to pick or wait for', async () => {
    api.post.mockResolvedValue({ data: { success: true, alreadyConnect: true, myProfile: { _id: 'me', connects: ['official'] } } });
    const store = await show({ _id: 'official', isOfficial: true });
    await click('.add-connect');
    expect(box.querySelector('.pick')).toBeNull();
    expect(api.post).toHaveBeenCalledWith('/connects/sendRequest/', { profile: 'official', relationTypes: [] });
    expect(store.getState().profile).toEqual({ _id: 'me', fullName: 'Me', connects: ['official'] });
    expect(box.querySelector('.button.connect')).not.toBeNull();
    expect(box.querySelector('.cencel-connect')).toBeNull();
});

test('a person still gets a request, with the relationship picked first', async () => {
    api.post.mockResolvedValue({ data: { success: true, message: 'Connect request sent', _id: 'rahim' } });
    await show({ _id: 'rahim' });
    await click('.add-connect');
    expect(api.post).not.toHaveBeenCalled();
    await click('.pick');
    expect(api.post).toHaveBeenCalledWith('/connects/sendRequest/', { profile: 'rahim', relationTypes: ['Friend'] });
    expect(box.querySelector('.cencel-connect')).not.toBeNull();
});

test('after Disconnect, Add Connect is there to come back with', async () => {
    api.post.mockResolvedValueOnce({ data: { myProfile: { _id: 'me', connects: ['official'] } } });
    await show({ _id: 'official', isOfficial: true });
    await click('.add-connect');
    api.post.mockResolvedValueOnce({ data: { myProfile: { _id: 'me', connects: [] } } });
    await click('.connect-options-menu-item');
    const add = box.querySelector('.add-connect');
    expect(add).not.toBeNull();
    expect(add.style.display).not.toBe('none');
});
