import { applyThemeMode } from './applyThemeMode';

const html = document.documentElement;

afterEach(() => {
  if (!document.body) html.appendChild(document.createElement('body'));
});

test('sets the theme on the page and its body', () => {
  applyThemeMode('light');
  expect(html.getAttribute('data-theme')).toBe('light');
  expect(document.body.getAttribute('data-theme')).toBe('light');
});

test('works before the body exists, and the body gets the last theme', () => {
  html.removeChild(document.body);
  expect(document.body).toBeNull();
  applyThemeMode('light');
  applyThemeMode('dark');
  expect(html.getAttribute('data-theme')).toBe('dark');

  html.appendChild(document.createElement('body'));
  document.dispatchEvent(new Event('DOMContentLoaded'));
  expect(document.body.getAttribute('data-theme')).toBe('dark');
});
