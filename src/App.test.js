import { render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { configureStore } from '@reduxjs/toolkit';
import Menu from './pages/Menu';
import { MENU_APPS } from './constants/menuApps';

// Menu only needs logout(); the real provider would load a session.
jest.mock('./hooks/useAuth', () => ({ useAuth: () => ({ logout: () => {} }) }));
// The feature flags and the account list ask the server.
jest.mock('./api/api', () => ({ __esModule: true, default: { get: () => new Promise(() => {}) } }));
jest.mock('./services/accountSessions', () => ({}));

test('menu page links every app plus the wallet', () => {
  const store = configureStore({ reducer: () => ({ profile: null, message: [] }) });
  const { container } = render(
    <Provider store={store}>
      <MemoryRouter>
        <Menu />
      </MemoryRouter>
    </Provider>
  );

  expect(screen.getByRole('heading', { name: 'Menu' })).toBeInTheDocument();
  const tiles = new Map(
    [...container.querySelectorAll('a.menu-tile')].map((tile) => [
      tile.getAttribute('href'),
      tile.querySelector('.menu-tile-label').textContent,
    ])
  );
  // Apps behind a feature flag may be hidden until the flags load.
  MENU_APPS.filter((app) => !app.flag).forEach((app) => {
    expect(tiles.get(app.href)).toBe(app.short);
  });
  expect(tiles.get('/wallet')).toBe('Wallet');
});
