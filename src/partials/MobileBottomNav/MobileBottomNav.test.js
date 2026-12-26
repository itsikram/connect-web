import React from "react";
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { configureStore } from "@reduxjs/toolkit";
import MobileBottomNav from "./MobileBottomNav";

jest.mock("../header/headerSelectors", () => ({
  formatBadgeCount: String,
  selectUnreadMessageCount: () => 0,
}));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const HIDDEN = "mobile-bottom-nav-hidden";
const isHidden = () => document.body.classList.contains(HIDDEN);
const size = (element, scrollHeight, clientHeight) =>
  Object.defineProperties(element, {
    scrollHeight: { configurable: true, value: scrollHeight },
    clientHeight: { configurable: true, value: clientHeight },
  });
const scroll = (element, y) => {
  element.scrollTop = y;
  (element === document.documentElement ? document : element).dispatchEvent(
    new Event("scroll"),
  );
};

let go;
const Go = () => {
  go = useNavigate();
  return null;
};

describe("MobileBottomNav", () => {
  let root;
  let host;
  const page = document.documentElement;

  const open = (path) =>
    act(() => {
      root.render(
        <Provider store={configureStore({ reducer: (state = {}) => state })}>
          <MemoryRouter initialEntries={[path]}>
            <Go />
            <MobileBottomNav />
          </MemoryRouter>
        </Provider>,
      );
    });

  beforeEach(() => {
    jest
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((run) => (run(), 0));
    size(page, 5000, 800);
    page.scrollTop = 0;
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    jest.restoreAllMocks();
  });

  it("slides away while reading down and back on the way up", () => {
    open("/");
    scroll(page, 60);
    expect(isHidden()).toBe(false);
    scroll(page, 400);
    expect(isHidden()).toBe(true);
    scroll(page, 380);
    expect(isHidden()).toBe(false);
  });

  it("follows a marked list, not other scrollers", () => {
    open("/message");
    const list = host.appendChild(document.createElement("ul"));
    size(list, 3000, 500);
    scroll(list, 10);
    scroll(list, 400);
    expect(isHidden()).toBe(false);
    list.setAttribute("data-hides-bottom-nav", "");
    scroll(list, 500);
    scroll(list, 600);
    expect(isHidden()).toBe(true);
  });

  it("stays put on Videos", () => {
    open("/watch");
    scroll(page, 200);
    scroll(page, 900);
    expect(isHidden()).toBe(false);
    act(() => go("/"));
    scroll(page, 1000);
    scroll(page, 1400);
    expect(isHidden()).toBe(true);
    act(() => go("/watch"));
    scroll(page, 1500);
    scroll(page, 2000);
    expect(isHidden()).toBe(false);
  });

  it("comes back on another tab and when a page has no bar", () => {
    open("/");
    scroll(page, 200);
    scroll(page, 400);
    expect(isHidden()).toBe(true);
    act(() => go("/connects"));
    expect(isHidden()).toBe(false);
    scroll(page, 500);
    scroll(page, 700);
    expect(isHidden()).toBe(true);
    act(() => go("/settings"));
    expect(isHidden()).toBe(false);
    expect(host.querySelector("nav")).toBeNull();
  });
});
