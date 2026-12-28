import { act, render, screen } from "@testing-library/react";
import React from "react";
import {
  forgetMyProfile,
  isOfflineError,
  readMyProfile,
  saveMyProfile,
  saveMyProfilePicture,
} from "./myProfileCache";
import useProfileSection from "./useProfileSection";
import { getSessionProfileId } from "../utils/bootCache";

jest.mock("../utils/bootCache", () => ({ getSessionProfileId: jest.fn() }));

const stores = new Map();
const pathOf = (key) => new URL(key.url || key, "http://localhost").href;
beforeAll(() => {
  global.Response = class {
    constructor(body) {
      this.body = body;
      this.ok = true;
    }
    async json() {
      return JSON.parse(this.body);
    }
  };
  global.caches = {
    open: async (name) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        match: async (key) => store.get(pathOf(key)),
        put: async (key, value) => void store.set(pathOf(key), value),
        delete: async (key) => store.delete(pathOf(key)),
        keys: async () => [...store.keys()].map((url) => ({ url })),
      };
    },
  };
});
const size = () => [...stores.values()].reduce((n, s) => n + s.size, 0);

beforeEach(() => {
  stores.clear();
  getSessionProfileId.mockReturnValue("alice");
  global.fetch = jest.fn(async () => new global.Response("img"));
});

test("only the signed-in account is saved or read", async () => {
  await saveMyProfile("alice", "posts", [{ _id: 1 }]);
  await expect(saveMyProfile("bob", "posts", [{ _id: 2 }])).resolves.toBe(false);
  await expect(readMyProfile("alice", "posts")).resolves.toEqual([{ _id: 1 }]);
  getSessionProfileId.mockReturnValue("bob");
  await expect(readMyProfile("alice", "posts")).resolves.toBeNull();
  await expect(readMyProfile("bob", "posts")).resolves.toBeNull();
});

test("logging out removes the lists and the pictures", async () => {
  await saveMyProfile("alice", "profile", { _id: "alice" });
  await saveMyProfilePicture("alice", "cover", "https://m/a.jpg?w=800");
  await saveMyProfilePicture("alice", "cover", "https://m/b.jpg?w=800");
  expect(global.fetch).toHaveBeenCalledTimes(2);
  expect(size()).toBe(3); // profile, the picture list, one picture
  await forgetMyProfile("alice");
  expect(size()).toBe(0);
});

test("knows no internet from a server answer", () => {
  expect(isOfflineError({ request: {}, message: "Network Error" })).toBe(true);
  expect(isOfflineError({ response: { status: 500 } })).toBe(false);
  expect(isOfflineError({ name: "CanceledError", message: "canceled" })).toBe(false);
});

const List = ({ id, load }) => {
  const { items, ready, unavailable } = useProfileSection("posts", id, load);
  if (!ready) return <p>loading</p>;
  if (unavailable) return <p>no internet</p>;
  return <p>{items.length ? items.join(",") : "empty"}</p>;
};
const settle = () => act(async () => new Promise((done) => setTimeout(done, 10)));
const offline = () => Promise.reject({ request: {}, message: "Network Error" });

test("shows the saved list without internet and keeps it", async () => {
  await saveMyProfile("alice", "posts", ["kept"]);
  const view = render(<List id="alice" load={offline} />);
  await settle();
  expect(screen.getByText("kept")).toBeTruthy();
  await expect(readMyProfile("alice", "posts")).resolves.toEqual(["kept"]);
  view.unmount();
});

test("with nothing saved says so and saves nothing, then loads when back online", async () => {
  let online = false;
  const view = render(<List id="alice" load={() => (online ? Promise.resolve(["new"]) : offline())} />);
  await settle();
  expect(screen.getByText("no internet")).toBeTruthy();
  await expect(readMyProfile("alice", "posts")).resolves.toBeNull();
  online = true;
  await act(async () => void window.dispatchEvent(new Event("online")));
  await settle();
  expect(screen.getByText("new")).toBeTruthy();
  await expect(readMyProfile("alice", "posts")).resolves.toEqual(["new"]);
  view.unmount();
});

test("someone else's list is not saved", async () => {
  const view = render(<List id="bob" load={() => Promise.resolve(["theirs"])} />);
  await settle();
  expect(screen.getByText("theirs")).toBeTruthy();
  expect(size()).toBe(0);
  view.unmount();
});
