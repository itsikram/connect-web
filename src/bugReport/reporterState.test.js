import React from "react";
import { act, renderHook, waitFor } from "@testing-library/react";

jest.mock("../api/api", () => ({ __esModule: true, default: { get: jest.fn() } }));

let api;
let reporter;
const start = () => {
  jest.isolateModules(() => {
    jest.doMock("react", () => React);
    api = require("../api/api").default;
    reporter = require("./reporterState");
  });
};
const answer = (allowed) => api.get.mockResolvedValue({ data: { allowed } });
const signIn = async (id) => {
  await act(async () => reporter.setReporterAccount(id));
};
const seen = () => renderHook(() => reporter.useReporterState()).result;

beforeEach(() => {
  localStorage.clear();
  start();
});

test("on by itself for someone on the list, and hidden only on their word", async () => {
  answer(true);
  const state = seen();
  await signIn("a");
  await waitFor(() => expect(state.current).toEqual({ allowed: true, on: true }));
  act(() => reporter.setBugButtonOn(false));
  expect(state.current).toEqual({ allowed: true, on: false });
});

test("nothing for anyone else, also where it was switched on before the list existed", async () => {
  localStorage.setItem("connect_bug_button", "1");
  answer(false);
  const state = seen();
  await signIn("b");
  expect(api.get).toHaveBeenCalledWith("/bug-reports/access");
  expect(state.current).toEqual({ allowed: false, on: false });
});

test("without a connection the last answer stands, for that account only", async () => {
  answer(true);
  await signIn("a");
  start();
  api.get.mockRejectedValue(new Error("offline"));
  const state = seen();
  await signIn("a");
  expect(state.current.on).toBe(true);
  await signIn("b");
  expect(state.current).toEqual({ allowed: false, on: false });
  await signIn("");
  expect(state.current.on).toBe(false);
});

test("taken off the list: gone at the next check", async () => {
  answer(true);
  const state = seen();
  await signIn("a");
  answer(false);
  await act(async () => reporter.checkBugAccess({ again: true }));
  expect(state.current.allowed).toBe(false);
  expect(localStorage.getItem("connect_bug_button_for")).toBe("");
});

test("a late answer about the account before is not used", async () => {
  let late;
  api.get.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
  const state = seen();
  await signIn("a");
  answer(false);
  await signIn("b");
  await act(async () => late({ data: { allowed: true } }));
  expect(state.current.allowed).toBe(false);
});
