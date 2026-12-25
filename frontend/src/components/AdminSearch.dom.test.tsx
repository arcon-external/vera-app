// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../toast";
import { ClientsPage } from "./ClientsPage";
import { UsersPage } from "./UsersPage";

// rc5 (#733): Admin > Users and Clients adopt the shared search pattern:
// the shared field and toolbar, token matching, highlights and no-match state.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const USERS = [
  { ID: 1, Email: "dewi@arcon.test", DisplayName: "Dewi Lestari", Role: "admin", LastLoginAt: "", IsActive: true, MustChangePassword: false },
  { ID: 2, Email: "budi@arcon.test", DisplayName: "Budi Santoso", Role: "staff", LastLoginAt: "", IsActive: true, MustChangePassword: false },
];
const CLIENTS = [
  { ID: 1, Code: 2, Name: "PT. Infineon Technologies Batam", PrimaryAddress: "Batam", QuotationCount: 4 },
  { ID: 2, Code: 11, Name: "PT. H-Tech Oilfield Equipment", PrimaryAddress: "Jakarta", QuotationCount: 1 },
];

vi.mock("@backend/backend/AdminAPI", () => ({
  ListUsers: vi.fn(async () => USERS),
  ListClients: vi.fn(async () => CLIENTS),
  ListEmailChangeRequests: vi.fn(async () => []),
  ListDeletionRequests: vi.fn(async () => []),
  CreateUser: vi.fn(),
  CreateClient: vi.fn(),
  DecideDeletion: vi.fn(),
  DecideEmailChange: vi.fn(),
  DeleteUser: vi.fn(),
  DeleteClient: vi.fn(),
  IssuePasswordReset: vi.fn(),
  SetUserActive: vi.fn(),
  SetUserEmail: vi.fn(),
  SetUserRole: vi.fn(),
  UpdateClient: vi.fn(),
}));

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function mount(node: React.ReactNode) {
  await act(async () => {
    root.render(<ToastProvider>{node}</ToastProvider>);
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function field(label: string): HTMLInputElement {
  const input = container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
  if (input === null) throw new Error(`no field ${label}`);
  return input;
}

function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("Admin users search (#733)", () => {
  it("uses the shared toolbar field with the agreed copy and shortcut hint", async () => {
    await mount(<UsersPage />);
    expect(container.querySelector("[data-list-toolbar]")).not.toBeNull();
    expect(field("Search users").placeholder).toBe("Name or email");
    expect(container.querySelector("kbd")?.textContent).toBe("/");
    expect(container.querySelector('[role="status"]')?.textContent).toBe("2 users");
  });

  it("ANDs whitespace tokens across name and email, and highlights them", async () => {
    await mount(<UsersPage />);
    type(field("Search users"), "budi santoso");
    expect(container.textContent).toContain("Budi Santoso");
    expect(container.textContent).not.toContain("Dewi Lestari");
    expect(container.querySelector("mark[data-search-match]")).not.toBeNull();
    expect(container.querySelector('[role="status"]')?.textContent).toBe("1 user matches “budi santoso”");
  });

  it("shows the shared no-match state with Clear search", async () => {
    await mount(<UsersPage />);
    type(field("Search users"), "zzz");
    const empty = container.querySelector("[data-search-empty]");
    expect(empty?.textContent).toContain("No users match “zzz”.");
    const clear = Array.from(empty?.querySelectorAll("button") ?? []).find(
      (button) => button.textContent === "Clear search"
    );
    if (clear === undefined) throw new Error("no Clear search");
    act(() => clear.click());
    expect(field("Search users").value).toBe("");
    expect(container.textContent).toContain("Dewi Lestari");
  });
});

describe("Admin clients search (#733)", () => {
  it("uses the shared field with the agreed copy", async () => {
    await mount(<ClientsPage />);
    expect(container.querySelector("[data-list-toolbar]")).not.toBeNull();
    expect(field("Search clients").placeholder).toBe("Name or code");
  });

  it("matches name tokens and the displayed two-digit code", async () => {
    await mount(<ClientsPage />);
    type(field("Search clients"), "infineon batam");
    expect(container.textContent).toContain("PT. Infineon Technologies Batam");
    expect(container.textContent).not.toContain("H-Tech");
    type(field("Search clients"), "02");
    expect(container.textContent).toContain("PT. Infineon Technologies Batam");
    expect(container.textContent).not.toContain("H-Tech");
  });

  it("shows the shared no-match state", async () => {
    await mount(<ClientsPage />);
    type(field("Search clients"), "zzz");
    expect(container.querySelector("[data-search-empty]")?.textContent).toContain(
      "No clients match “zzz”."
    );
  });
});
