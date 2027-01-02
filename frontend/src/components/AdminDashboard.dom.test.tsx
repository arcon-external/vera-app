import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminDashboard } from "./AdminDashboard";
import { ToastProvider } from "../toast";

const { listClientsMock, listUsersMock, deleteCompanyMock } = vi.hoisted(() => ({
  listClientsMock: vi.fn(async (..._args: unknown[]) => []),
  listUsersMock: vi.fn(async (..._args: unknown[]) => []),
  deleteCompanyMock: vi.fn(async (..._args: unknown[]) => ({
    StorageWarning: "",
  })),
}));

vi.mock("@backend/backend/AdminAPI", () => ({
  ListClients: (...args: unknown[]) => listClientsMock(...args),
  ListUsers: (...args: unknown[]) => listUsersMock(...args),
  ListDeletionRequests: vi.fn(async () => []),
  ListEmailChangeRequests: vi.fn(async () => []),
  CreateClient: vi.fn(),
  DeleteClient: vi.fn(),
  UpdateClient: vi.fn(),
  CreateUser: vi.fn(),
  DecideDeletion: vi.fn(),
  DecideEmailChange: vi.fn(),
  DeleteUser: vi.fn(),
  IssuePasswordReset: vi.fn(),
  SetUserActive: vi.fn(),
  SetUserEmail: vi.fn(),
  SetUserRole: vi.fn(),
  ClearCompanyLogo: vi.fn(),
  DeleteCompany: (...args: unknown[]) => deleteCompanyMock(...args),
  ExportCompanyData: vi.fn(),
  GetCompanyLabels: vi.fn(async () => []),
  GetCompanyLogo: vi.fn(),
  GetCompanyProfile: vi.fn(),
  GetCompanyUnits: vi.fn(async () => []),
  GetCurrencyCatalogue: vi.fn(async () => []),
  SetCompanyLogo: vi.fn(),
  UpdateCompanyGeneral: vi.fn(),
  UpdateCompanyLabels: vi.fn(),
  UpdateCompanyUnits: vi.fn(),
  UpdatePortalTheme: vi.fn(),
  UpdateQuotationTheme: vi.fn(),
}));
vi.mock("@backend/backend/AuthAPI", () => ({
  ChangePassword: vi.fn(),
  LogoutEverywhere: vi.fn(),
  MyEmailChangeRequests: vi.fn(async () => []),
  RequestDeletion: vi.fn(),
  RequestEmailChange: vi.fn(),
  UpdateProfile: vi.fn(),
}));
vi.mock("@backend/backend/Quotation", () => ({
  PickDirectory: vi.fn(),
  RefreshCompanyIdentity: vi.fn(),
}));
vi.mock("@backend/backend/UpdateAPI", () => ({
  CheckForUpdates: vi.fn(),
  Version: vi.fn(async () => "v0.0.0"),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  listClientsMock.mockClear();
  listUsersMock.mockClear();
  deleteCompanyMock.mockClear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

async function renderTab(
  tab: "clients" | "team" | "backups",
  props: { companyName?: string; onDeleted?: () => void } = {}
): Promise<void> {
  await act(async () => {
    root.render(
      <ToastProvider>
        <AdminDashboard tab={tab} {...props} />
      </ToastProvider>
    );
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function typeInto(element: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
    element,
    value
  );
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

function deleteButton(): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
    (button) => button.textContent === "Delete company data"
  );
  if (!found) throw new Error("delete button not found");
  return found;
}

describe("AdminDashboard body follows the page (issue #494)", () => {
  it("opens Clients first and swaps to Team when the page changes", async () => {
    await renderTab("clients");
    expect(document.querySelector("#clients-heading")).not.toBeNull();
    expect(listClientsMock).toHaveBeenCalledTimes(1);

    await renderTab("team");
    expect(document.querySelector("#users-heading")).not.toBeNull();
    expect(document.querySelector("#clients-heading")).toBeNull();
    expect(listUsersMock).toHaveBeenCalledTimes(1);
  });

  it("renders no Admin tablist of its own", async () => {
    await renderTab("clients");
    expect(document.querySelector('[aria-label="Admin sections"]')).toBeNull();
    expect(document.querySelector("[role=tablist]")).toBeNull();
    expect(document.querySelector("[role=tabpanel]")).toBeNull();
  });

  it("renders company data export and deletion on the backups tab", async () => {
    await renderTab("backups");
    expect(document.body.textContent).toContain("Company data export");
    expect(document.body.textContent).toContain("Export company data");
    expect(document.body.textContent).toContain("Delete company data");
    expect(document.body.textContent).not.toContain("Database backup");
    expect(document.body.textContent).not.toContain("Restore database");
  });

  it("keeps delete disabled when companyName is omitted or empty", async () => {
    for (const props of [{}, { companyName: "" }]) {
      await renderTab("backups", props);
      const textInput = document.querySelector<HTMLInputElement>('input[type="text"]');
      const passwordInput = document.querySelector<HTMLInputElement>('input[type="password"]');
      expect(textInput).not.toBeNull();
      expect(passwordInput).not.toBeNull();
      act(() => {
        typeInto(textInput!, "PT Beta");
        typeInto(passwordInput!, "secret");
      });
      expect(deleteButton().disabled).toBe(true);
    }
  });

  it("does not arm delete on padded confirmation text", async () => {
    await renderTab("backups", { companyName: "PT Beta" });
    const textInput = document.querySelector<HTMLInputElement>('input[type="text"]');
    const passwordInput = document.querySelector<HTMLInputElement>('input[type="password"]');
    expect(textInput).not.toBeNull();
    expect(passwordInput).not.toBeNull();
    act(() => {
      typeInto(textInput!, "  PT Beta  ");
      typeInto(passwordInput!, "secret");
    });
    expect(deleteButton().disabled).toBe(true);
  });

  it("deletes with exact companyName and password and invokes onDeleted", async () => {
    const onDeleted = vi.fn();
    await renderTab("backups", { companyName: "PT Beta", onDeleted });
    const textInput = document.querySelector<HTMLInputElement>('input[type="text"]');
    const passwordInput = document.querySelector<HTMLInputElement>('input[type="password"]');
    expect(textInput).not.toBeNull();
    expect(passwordInput).not.toBeNull();
    act(() => {
      typeInto(textInput!, "PT Beta");
      typeInto(passwordInput!, "secret");
    });
    expect(deleteButton().disabled).toBe(false);
    await act(async () => {
      deleteButton().click();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(deleteCompanyMock).toHaveBeenCalledTimes(1);
    expect(deleteCompanyMock).toHaveBeenCalledWith("PT Beta", "secret");
    expect(onDeleted).toHaveBeenCalledTimes(1);
  });
});
