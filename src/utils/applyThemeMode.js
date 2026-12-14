// "default" follows the device's light/dark setting and keeps following it
// while the app is open; "light" and "dark" are fixed.
const systemQuery =
    typeof window !== 'undefined' && window.matchMedia
        ? window.matchMedia('(prefers-color-scheme: light)')
        : null;

let followingSystem = false;

// Phone status bar / browser bar colour (Android and the installed app use
// this). The header floats over the page, so this is the page's own colour:
// --lg-page-base in liquid-glass.css.
const THEME_BAR_COLORS = { dark: '#0a0e0f', light: '#eef2f7' };

const setThemeBarColor = (mode) => {
    const color = THEME_BAR_COLORS[mode] || THEME_BAR_COLORS.dark;
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
        meta.setAttribute('content', color);
    });
};

const setTheme = (mode) => {
    document.documentElement.setAttribute('data-theme', mode);
    // On the pre-rendered home page the app can start before <body> exists
    // (store.js paints the last theme right away); index.js waits for the page
    // before it renders, and the body gets its theme here.
    if (document.body) {
        document.body.setAttribute('data-theme', mode);
    } else {
        document.addEventListener(
            'DOMContentLoaded',
            () => document.body.setAttribute('data-theme', document.documentElement.getAttribute('data-theme')),
            { once: true }
        );
    }
    setThemeBarColor(mode);
};

const onSystemThemeChange = (event) => {
    if (followingSystem) setTheme(event.matches ? 'light' : 'dark');
};

if (systemQuery) {
    if (systemQuery.addEventListener) systemQuery.addEventListener('change', onSystemThemeChange);
    else if (systemQuery.addListener) systemQuery.addListener(onSystemThemeChange);
}

export const applyThemeMode = (themeMode) => {
    followingSystem = themeMode === 'default';
    if (followingSystem) {
        setTheme(systemQuery?.matches ? 'light' : 'dark');
        return;
    }
    setTheme(themeMode === 'light' ? 'light' : 'dark');
};
