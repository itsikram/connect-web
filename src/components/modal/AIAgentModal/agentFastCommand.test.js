import { banglaNamePattern, findExactPerson, isExactName, parseFastCommand } from "./agentFastCommand";

const run = (text) => {
  const command = parseFastCommand(text);
  if (!command) return null;
  const extra = command.person || command.parameters.query || command.parameters.value || command.parameters.route;
  return extra ? `${command.action} ${extra}` : command.action;
};

describe("instant commands", () => {
  test.each([
    ["open settings", "navigate_settings"],
    ["Please open the settings page.", "navigate_settings"],
    ["can you go to messages?", "navigate_message"],
    ["go home", "navigate_home"],
    ["open my profile", "navigate_profile"],
    ["settings e jao", "navigate_settings"],
    ["notes kholo", "navigate_notes"],
    ["সেটিংসে যাও", "navigate_settings"],
    ["সেটিংস খোলো।", "navigate_settings"],
    ["আমার প্রোফাইল খুলে দাও", "navigate_profile"],
    ["ক্যামেরা চালু করো", "navigate_camera"],
    ["ওয়ালেট খুলুন", "navigate_wallet"],
    ["open notifications", "NAVIGATE notifications"],
    ["play ludo", "start_ludo"],
    ["লুডো খেলবো", "start_ludo"],
    ["start a chess game", "start_chess"],
    ["daba khelbo", "start_chess"],
    ["দাবা খেলবো", "start_chess"],
    ["play carrom", "start_carrom"],
    ["let's play a game of carom", "start_carrom"],
    ["please start the carrom board game", "start_carrom"],
    ["carrom khelbo", "start_carrom"],
    ["karom board khela shuru koro", "start_carrom"],
    ["ক্যারম খেলবো", "start_carrom"],
    ["ক্যারাম বোর্ড খেলতে চাই", "start_carrom"],
    ["turn on dark mode", "CHANGE_SETTING dark"],
    ["set dark mode", "CHANGE_SETTING dark"],
    ["ডার্ক মোড চালু করো", "CHANGE_SETTING dark"],
    ["light theme koro", "CHANGE_SETTING light"],
    ["search youtube for lo-fi beats", "SEARCH_YOUTUBE lo-fi beats"],
    ["ইউটিউবে নজরুল গীতি খুঁজে দাও", "SEARCH_YOUTUBE নজরুল গীতি"],
    ["call Rahim", "START_AUDIO_CALL Rahim"],
    ["call my mom", "START_AUDIO_CALL mom"],
    ["video call Md Atik please", "START_VIDEO_CALL Md Atik"],
    ["make a video call to Rahim", "START_VIDEO_CALL Rahim"],
    ["rahim ke call dao", "START_AUDIO_CALL rahim"],
    ["rahim ke video call koro", "START_VIDEO_CALL rahim"],
    ["রহিমকে কল দাও", "START_AUDIO_CALL রহিম"],
    ["রহিম ভাইকে ভিডিও কল করো", "START_VIDEO_CALL রহিম ভাই"],
    ["message Rahima", "OPEN_CHAT Rahima"],
    ["open Atik's profile", "VIEW_PROFILE Atik"],
    ["atik er profile dekhao", "VIEW_PROFILE atik"],
    ["রহিমের প্রোফাইল দেখাও", "VIEW_PROFILE রহিম"],
  ])("%s", (text, expected) => {
    expect(run(text)).toBe(expected);
  });

  // Everything here used to run a wrong action from a loose word match.
  test.each([
    "translate this to Bangla",
    "what are the health benefits of mango",
    "I prefer tea",
    "where is Bangladesh",
    "tell me about photosynthesis",
    "how to delete my last post",
    "how do I create a post",
    "complete my task",
    "context matters in writing",
    "open settings and turn on dark mode",
    "call Rahim and tell him I am late",
    "call him",
    "ওকে কল দাও",
    "call me back later",
    "call Rahim tomorrow at 5",
    "show my tasks",
    "আমার টাস্ক দেখাও",
    "open a bank account",
    "go to sleep early every day",
    "search youtube for cats and download the first one",
    "turn off dark mode",
    "I had rice and eggs",
    "what are the rules of carrom",
    "play carrom with Rahim",
    "settings",
    "hello",
    "",
  ])("leaves %j to the model", (text) => {
    expect(parseFastCommand(text)).toBeNull();
  });
});

describe("finding the person", () => {
  const people = [
    { id: "1", name: "Md Rahim Uddin", names: ["rahim22"] },
    { id: "2", name: "Rahima Khatun" },
    { id: "3", name: "Karim Ahmed" },
    { id: "4", name: "Karim Hossain" },
    { id: "5", name: "Salma Begum", relationshipTypes: ["Parent"], gender: "female" },
    { id: "6", name: "Tanvir", names: ["তানভীর"] },
  ];
  const find = (name) => findExactPerson(name, people)?.id || null;

  test.each([
    ["Rahim", "1"],
    ["rahim22", "1"],
    ["Rahim bhai", "1"],
    ["রহিম", "1"],
    ["রহিমা", "2"],
    ["তানভীর", "6"],
    ["Tanvir", "6"],
    ["mom", "5"],
    ["আম্মু", "5"],
    ["Karim Ahmed", "3"],
  ])("%s", (name, id) => expect(find(name)).toBe(id));

  test("does not guess", () => {
    expect(find("Karim")).toBeNull();
    expect(find("Rahin")).toBeNull();
    expect(find("dad")).toBeNull();
    expect(find("Someone Else")).toBeNull();
    expect(find("")).toBeNull();
  });

  test.each([
    ["আতিক", "Atik"],
    ["সাকিব", "Shakib"],
    ["মোহাম্মদ", "Mohammad"],
    ["নুসরাত", "Nusrat"],
    ["জাহিদ", "Zahid"],
    ["সুমাইয়া", "Sumaiya"],
    ["রিয়া", "Riya"],
    ["আয়েশা", "Ayesha"],
    ["আব্দুল", "Abdul"],
    ["মেহেদী", "Mehedi"],
  ])("%s is %s", (bangla, latin) => {
    expect(isExactName(bangla, latin)).toBe(true);
  });

  test("close names stay apart", () => {
    expect(isExactName("রহিম", "Rahima")).toBe(false);
    expect(isExactName("করিম", "Karam")).toBe(false);
    expect(banglaNamePattern("Rahim")).toBeNull();
  });
});
