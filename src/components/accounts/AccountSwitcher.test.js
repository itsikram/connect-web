import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import AccountSwitcher, { HeaderAccounts, openAccountSwitcher } from "./AccountSwitcher";
import SavedAccounts from "./SavedAccounts";
import AccountsCard from "../setting/AccountsCard";
import { markExpired, rememberSession, updateAccount } from "../../utils/accountVault";
import { makeSession } from "../../utils/accountTestSession";
import { setUserInStorage } from "../../utils/storageUtils";
import { showErrorToast, showInfoToast } from "../../utils/toastUtils";
import { leaveSwitchNotice } from "../../utils/accountNotice";
import { isCallBusy } from "../../utils/callSession";

const mockNavigate = jest.fn();
let mockAuth;
jest.mock(
  "react-router-dom",
  () => ({
    useNavigate: () => mockNavigate,
    Link: ({ to, children, ...rest }) => <a href={to} {...rest}>{children}</a>,
  }),
  { virtual: true },
);
jest.mock("../../hooks/useAuth", () => ({ useAuth: () => mockAuth }));
jest.mock("../../utils/callSession", () => ({ isCallBusy: jest.fn(() => false) }));
jest.mock("../../utils/toastUtils", () => ({
  showErrorToast: jest.fn(),
  showInfoToast: jest.fn(),
  showSuccessToast: jest.fn(),
}));
jest.mock("../../services/webNotificationService", () => ({
  __esModule: true,
  default: { getBrowserId: () => "browser-1" },
}));
jest.mock("../../services/accountSessions", () => ({
  refreshAccountSummaries: jest.fn(),
  registerAccountsForPush: jest.fn(),
  renewAccounts: jest.fn(),
}));
jest.mock("../setting/settingUi", () => ({
  SettingCard: ({ title, children }) => <section><h3>{title}</h3>{children}</section>,
  SettingRow: ({ label, note, children }) => <div>{label}{note}{children}</div>,
}));

const ann = makeSession("a", "Ann");
const bob = makeSession("b", "Bob");

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  jest.clearAllMocks();
  isCallBusy.mockReturnValue(false);
  mockAuth = {
    isAuthenticated: true,
    switchingTo: null,
    switchAccount: jest.fn(async () => undefined),
    removeAccount: jest.fn(() => true),
    logout: jest.fn(),
  };
  rememberSession(ann);
  rememberSession(bob);
  updateAccount("user-b", { username: "bob", unread: 120 });
  setUserInStorage(ann);
});

const openDialog = () => {
  render(<AccountSwitcher />);
  act(() => openAccountSwitcher());
  return screen.getByRole("dialog", { name: "Switch account" });
};

it("shows every account and switches to the one picked", async () => {
  const dialog = openDialog();
  expect(dialog).toHaveFocus();
  const current = within(dialog).getByRole("button", { name: "Ann Test, in use now" });
  expect(current).toBeDisabled();
  const other = within(dialog).getByRole("button", { name: "Switch to Bob Test, 120 new" });
  expect(other).toHaveTextContent("@bob");
  expect(other).toHaveTextContent("99+");
  await act(async () => { fireEvent.click(other); });
  expect(mockAuth.switchAccount).toHaveBeenCalledWith("user-b");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("closes with Escape and gives the focus back", () => {
  render(<><button type="button">opener</button><AccountSwitcher /></>);
  screen.getByText("opener").focus();
  act(() => openAccountSwitcher());
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByText("opener")).toHaveFocus();
});

it("says why an account can't be opened", async () => {
  mockAuth.switchAccount.mockResolvedValue({ success: false, code: "call", error: "Finish your call first." });
  const dialog = openDialog();
  await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: /Bob/ })); });
  expect(showErrorToast).toHaveBeenCalledWith("Finish your call first.");
});

it("sends an ended account to the login page", async () => {
  markExpired(bob.accessToken);
  mockAuth.switchAccount.mockResolvedValue({ success: false, code: "expired", error: "x" });
  const dialog = openDialog();
  await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Log in again as Bob Test" })); });
  expect(mockNavigate).toHaveBeenCalledWith("/login?add=1", { state: { signInAs: "Bob Test" } });
});

it("the header menu lists only the other accounts", () => {
  const onDone = jest.fn();
  render(<HeaderAccounts onDone={onDone} />);
  expect(screen.queryByRole("button", { name: /Ann/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Add another account" }));
  expect(onDone).toHaveBeenCalled();
  expect(mockNavigate).toHaveBeenCalledWith("/login?add=1");
});

it("can't add a sixth account", () => {
  ["1", "2", "3"].forEach((id) => rememberSession(makeSession(id, `N${id}`)));
  const dialog = openDialog();
  expect(within(dialog).getByRole("button", { name: "Add another account" })).toBeDisabled();
  expect(dialog).toHaveTextContent("You can stay logged in to 5 accounts");
});

it("names the account after a switch, and the one being opened", () => {
  leaveSwitchNotice("Ann Test", { unlocked: true });
  const { rerender } = render(<AccountSwitcher />);
  expect(showInfoToast).toHaveBeenCalledWith("You're now using Connect as Ann Test");
  mockAuth = { ...mockAuth, switchingTo: { userId: "user-b", name: "Bob Test" } };
  rerender(<AccountSwitcher />);
  expect(screen.getByRole("status")).toHaveTextContent("Opening Bob Test…");
});

it("answers the service worker, and keeps a call going", () => {
  const handlers = {};
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { addEventListener: (type, fn) => { handlers[type] = fn; }, removeEventListener: () => {} },
  });
  isCallBusy.mockReturnValue(true);
  const { unmount } = render(<AccountSwitcher />);
  const port = { postMessage: jest.fn() };
  handlers.message({ data: { type: "OPEN_FOR_ACCOUNT", url: "/message/1" }, ports: [port] });
  expect(port.postMessage).toHaveBeenCalledWith(true);
  expect(showErrorToast).toHaveBeenCalledWith("Finish your call before switching accounts.");
  unmount();
  delete navigator.serviceWorker;
});

it("the login page offers the stored accounts, and asks for a password only when needed", async () => {
  mockAuth.isAuthenticated = false;
  localStorage.removeItem("user");
  mockAuth.switchAccount.mockResolvedValue({ success: false, code: "expired" });
  const onSignInAgain = jest.fn();
  render(<SavedAccounts onSignInAgain={onSignInAgain} />);
  fireEvent.click(screen.getByRole("button", { name: "Remove Ann Test from this device" }));
  expect(mockAuth.removeAccount).toHaveBeenCalledWith("user-a");
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Switch to Bob/ })); });
  await waitFor(() => expect(onSignInAgain).toHaveBeenCalledWith(expect.objectContaining({ userId: "user-b" })));
});

it("Settings logs out of one other account, or of all", () => {
  jest.spyOn(window, "confirm").mockReturnValue(true);
  render(<AccountsCard />);
  expect(screen.getAllByRole("button", { name: "Log out" })).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Log out" }));
  expect(mockAuth.removeAccount).toHaveBeenCalledWith("user-b");
  fireEvent.click(screen.getByRole("button", { name: "Log out all" }));
  expect(mockAuth.logout).toHaveBeenCalledWith({ all: true });
  window.confirm.mockRestore();
});
