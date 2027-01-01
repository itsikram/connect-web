/**
 * The tiles of the /menu page, by section. The header search lists the same
 * tiles (constants/appSearchIndex.js), so a new tile can be searched at once.
 */
import { BRAND_TILES, MENU_APPS } from "./menuApps";

const APP_BY_KEY = MENU_APPS.reduce((acc, app) => {
  acc[app.key] = app;
  return acc;
}, {});

const app = (key, extra) => ({ ...APP_BY_KEY[key], ...extra });

export const MENU_SECTIONS = [
  {
    id: "people",
    title: "Chat & friends",
    items: [
      {
        key: "messages",
        short: "Messages",
        href: "/message",
        icon: "fas fa-comment-dots",
        colors: BRAND_TILES.mid,
        say: "Messages. Chat with people.",
        sayBn: "মেসেজ। মানুষের সাথে কথা বলুন।",
        badge: "messages",
      },
      {
        key: "connects",
        short: "Connects",
        href: "/connects",
        icon: "fas fa-user-friends",
        colors: BRAND_TILES.deep,
        say: "Connects. Your friends and people you know.",
        sayBn: "কানেক্টস। আপনার বন্ধু আর পরিচিত মানুষ।",
      },
      app("walkie-talkie", { icon: "fas fa-walkie-talkie", colors: BRAND_TILES.dark }),
      app("call-recordings", { icon: "fas fa-phone-record", colors: BRAND_TILES.mid }),
      {
        key: "find-friends",
        short: "Find friends",
        href: "/connects/suggestions",
        icon: "fas fa-user-plus",
        colors: BRAND_TILES.deep,
        say: "Find friends. Add new people.",
        sayBn: "বন্ধু খুঁজুন। নতুন মানুষ যোগ করুন।",
      },
    ],
  },
  {
    id: "watch",
    title: "Watch & play",
    items: [
      {
        key: "videos",
        short: "Videos",
        href: "/watch",
        icon: "fas fa-play",
        colors: BRAND_TILES.mid,
        say: "Videos. Watch videos.",
        sayBn: "ভিডিও। ভিডিও দেখুন।",
      },
      app("video-player", { icon: "fas fa-music", colors: BRAND_TILES.deep }),
      {
        key: "saved-videos",
        short: "Saved videos",
        href: "/downloads",
        icon: "fas fa-film",
        colors: BRAND_TILES.dark,
        say: "Saved videos. Watch them without internet.",
        sayBn: "সেভ করা ভিডিও। ইন্টারনেট ছাড়াই দেখুন।",
      },
      app("camera", { icon: "fas fa-camera", colors: BRAND_TILES.deep }),
      app("ludo", { icon: "fas fa-dice", colors: BRAND_TILES.dark }),
      app("chess", { icon: "fas fa-chess-knight", colors: BRAND_TILES.mid }),
      app("carrom", { icon: "fas fa-carrom", colors: BRAND_TILES.deep }),
      app("chorpolice", { icon: "fas fa-chor-police", colors: BRAND_TILES.dark }),
      app("callbreak", { icon: "fas fa-call-break", colors: BRAND_TILES.mid }),
      app("pool", { icon: "fas fa-pool-8", colors: BRAND_TILES.deep }),
      app("yt-download", { icon: "fab fa-youtube", colors: ["#EF4444", "#B91C1C"] }),
    ],
  },
  {
    id: "tools",
    title: "Daily tools",
    items: [
      app("notes", { icon: "fas fa-sticky-note", colors: BRAND_TILES.mid }),
      app("tasks", { icon: "fas fa-clipboard-check", colors: BRAND_TILES.deep }),
      app("timer", { icon: "fas fa-stopwatch", colors: BRAND_TILES.dark }),
      app("calendar", { icon: "fas fa-calendar-alt", colors: BRAND_TILES.deep }),
      app("habits", { icon: "fas fa-chart-line", colors: BRAND_TILES.dark }),
      app("flashcards", { icon: "fas fa-clone", colors: BRAND_TILES.mid }),
    ],
  },
  {
    id: "more",
    title: "More",
    items: [
      app("health", { icon: "fas fa-heartbeat", colors: BRAND_TILES.mid }),
      app("emotion-detector", { icon: "fas fa-smile", colors: BRAND_TILES.deep }),
      app("heart-rate", { icon: "fas fa-heart", colors: BRAND_TILES.dark }),
      app("blood-pressure", { icon: "fas fa-stethoscope", colors: BRAND_TILES.deep }),
      app("rehab", { icon: "fas fa-hand-holding-heart", colors: BRAND_TILES.dark }),
      {
        key: "marketplace",
        short: "Marketplace",
        href: "/marketplace",
        icon: "fas fa-store",
        colors: BRAND_TILES.mid,
        say: "Marketplace. Buy and sell things.",
        sayBn: "মার্কেটপ্লেস। জিনিস কেনাবেচা করুন।",
      },
      {
        key: "wallet",
        short: "Wallet",
        href: "/wallet",
        icon: "fas fa-wallet",
        colors: BRAND_TILES.dark,
        say: "Wallet. Your coins.",
        sayBn: "ওয়ালেট। আপনার কয়েন।",
      },
      {
        key: "download-app",
        short: "Get the app",
        href: "/download-app",
        icon: "fas fa-mobile-alt",
        colors: BRAND_TILES.mid,
        say: "Get the app. Install Connect on your phone.",
        sayBn: "অ্যাপ নিন। ফোনে কানেক্ট ইনস্টল করুন।",
      },
      app("bug-reports", { icon: "fas fa-bug", colors: BRAND_TILES.dark }),
      app("settings", { icon: "fas fa-cog", colors: BRAND_TILES.deep }),
    ],
  },
];
