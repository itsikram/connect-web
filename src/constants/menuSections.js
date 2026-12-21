/**
 * The tiles of the /menu page, by section. The header search lists the same
 * tiles (constants/appSearchIndex.js), so a new tile can be searched at once.
 */
import { MENU_APPS } from "./menuApps";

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
        colors: ["#22C55E", "#15803D"],
        say: "Messages. Chat with people.",
        sayBn: "মেসেজ। মানুষের সাথে কথা বলুন।",
        badge: "messages",
      },
      {
        key: "connects",
        short: "Connects",
        href: "/connects",
        icon: "fas fa-user-friends",
        colors: ["#06ACCE", "#075F78"],
        say: "Connects. Your friends and people you know.",
        sayBn: "কানেক্টস। আপনার বন্ধু আর পরিচিত মানুষ।",
      },
      app("walkie-talkie", { icon: "fas fa-walkie-talkie", colors: ["#F59E0B", "#B45309"] }),
      {
        key: "find-friends",
        short: "Find friends",
        href: "/connects/suggestions",
        icon: "fas fa-user-plus",
        colors: ["#14B8A6", "#0F766E"],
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
        colors: ["#F97316", "#C2410C"],
        say: "Videos. Watch videos.",
        sayBn: "ভিডিও। ভিডিও দেখুন।",
      },
      app("video-player", { icon: "fas fa-music", colors: ["#EC4899", "#BE185D"] }),
      {
        key: "saved-videos",
        short: "Saved videos",
        href: "/downloads",
        icon: "fas fa-film",
        colors: ["#8B5CF6", "#6D28D9"],
        say: "Saved videos. Watch them without internet.",
        sayBn: "সেভ করা ভিডিও। ইন্টারনেট ছাড়াই দেখুন।",
      },
      app("camera", { icon: "fas fa-camera", colors: ["#0EA5E9", "#0369A1"] }),
      app("ludo", { icon: "fas fa-dice", colors: ["#F43F5E", "#F59E0B"] }),
      app("chess", { icon: "fas fa-chess-knight", colors: ["#6366F1", "#4338CA"] }),
      app("yt-download", { icon: "fab fa-youtube", colors: ["#EF4444", "#B91C1C"] }),
    ],
  },
  {
    id: "tools",
    title: "Daily tools",
    items: [
      app("notes", { icon: "fas fa-sticky-note", colors: ["#EAB308", "#A16207"] }),
      app("tasks", { icon: "fas fa-clipboard-check", colors: ["#10B981", "#047857"] }),
      app("timer", { icon: "fas fa-stopwatch", colors: ["#A855F7", "#7E22CE"] }),
      app("calendar", { icon: "fas fa-calendar-alt", colors: ["#F43F5E", "#BE123C"] }),
      app("habits", { icon: "fas fa-chart-line", colors: ["#84CC16", "#4D7C0F"] }),
      app("flashcards", { icon: "fas fa-clone", colors: ["#06B6D4", "#0E7490"] }),
    ],
  },
  {
    id: "more",
    title: "More",
    items: [
      app("health", { icon: "fas fa-heartbeat", colors: ["#22C55E", "#15803D"] }),
      app("emotion-detector", { icon: "fas fa-smile", colors: ["#F59E0B", "#B45309"] }),
      app("heart-rate", { icon: "fas fa-heart", colors: ["#F43F5E", "#BE123C"] }),
      app("blood-pressure", { icon: "fas fa-stethoscope", colors: ["#8B5CF6", "#6D28D9"] }),
      app("rehab", { icon: "fas fa-hand-holding-heart", colors: ["#EC4899", "#BE185D"] }),
      {
        key: "marketplace",
        short: "Marketplace",
        href: "/marketplace",
        icon: "fas fa-store",
        colors: ["#14B8A6", "#0F766E"],
        say: "Marketplace. Buy and sell things.",
        sayBn: "মার্কেটপ্লেস। জিনিস কেনাবেচা করুন।",
      },
      {
        key: "wallet",
        short: "Wallet",
        href: "/wallet",
        icon: "fas fa-wallet",
        colors: ["#F59E0B", "#B45309"],
        say: "Wallet. Your coins.",
        sayBn: "ওয়ালেট। আপনার কয়েন।",
      },
      {
        key: "download-app",
        short: "Get the app",
        href: "/download-app",
        icon: "fas fa-mobile-alt",
        colors: ["#0EA5E9", "#0369A1"],
        say: "Get the app. Install Connect on your phone.",
        sayBn: "অ্যাপ নিন। ফোনে কানেক্ট ইনস্টল করুন।",
      },
      app("settings", { icon: "fas fa-cog", colors: ["#64748B", "#334155"] }),
    ],
  },
];
