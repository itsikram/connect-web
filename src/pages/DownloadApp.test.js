import React from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { MemoryRouter } from "react-router-dom";
import axios from "axios";
import DownloadApp from "./DownloadApp";

jest.mock("axios", () => ({ __esModule: true, default: { get: jest.fn() } }));

test("#install-help is scrolled to again once the version list above it has loaded", async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  window.location.hash = "#install-help";
  const seen = [];
  HTMLElement.prototype.scrollIntoView = function () {
    seen.push([this.id, document.querySelectorAll(".download-app-version").length]);
  };
  axios.get.mockImplementation(async (url) => ({
    data: url.endsWith("/apk-versions") ? { versions: [{ id: "1", version: "2.4.11", url: "x" }] } : {},
  }));

  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => {
    root.render(<MemoryRouter><DownloadApp /></MemoryRouter>);
  });

  expect(seen[seen.length - 1]).toEqual(["install-help", 1]);
  act(() => root.unmount());
});
