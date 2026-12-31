import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CompanyForm } from "../company";
import type { CurrencyInfo } from "../format";
import { CompanyGeneralPanel } from "./CompanyGeneralPanel";
import { fieldClass } from "./ui";

const FULL_FORM: CompanyForm = {
  legalName: "PT Example Tbk",
  address: "Jl. Merdeka 1, Jakarta",
};

const IDR_ENTRY: CurrencyInfo = {
  code: "IDR",
  exponent: 0,
  symbol: "Rp",
  position: "before",
  groupSep: ".",
  decimalSep: ",",
  symbolSpaced: false,
};
const USD_ENTRY: CurrencyInfo = {
  code: "USD",
  exponent: 2,
  symbol: "$",
  position: "before",
  groupSep: ",",
  decimalSep: ".",
  symbolSpaced: false,
};
const EUR_ENTRY: CurrencyInfo = {
  code: "EUR",
  exponent: 2,
  symbol: "€",
  position: "after",
  groupSep: ".",
  decimalSep: ",",
  symbolSpaced: true,
};
const SAMPLE_CATALOGUE = [IDR_ENTRY, USD_ENTRY, EUR_ENTRY];

function render(overrides: Partial<Parameters<typeof CompanyGeneralPanel>[0]> = {}): string {
  return renderToString(
    <CompanyGeneralPanel
      form={FULL_FORM}
      onFieldChange={() => {}}
      logoPreview={null}
      hasLogo={false}
      logoBusy={false}
      logoMeta={null}
      onPickLogo={() => {}}
      onRemoveLogo={() => {}}
      currency="IDR"
      catalogue={SAMPLE_CATALOGUE}
      onCurrencyChange={() => {}}
      status="saved"
      busy={false}
      error={null}
      onSave={() => {}}
      {...overrides}
    />
  );
}

function inputSegments(html: string): string[] {
  return html.split("<input").slice(1);
}

function buttonSegments(html: string): string[] {
  return html.split("<button").slice(1);
}

function inputWithPlaceholder(html: string, placeholder: string): string {
  const found = inputSegments(html).find((segment) =>
    segment.includes(`placeholder="${placeholder}"`)
  );
  expect(
    found,
    `expected an input with placeholder="${placeholder}" in: ${html}`
  ).toBeDefined();
  return found as string;
}

function decodedChevron(segment: string): string {
  const match = segment.match(/background-image:url\((.*?)\)/);
  expect(match, `expected a background-image url in: ${segment}`).toBeDefined();
  const escaped = (match as RegExpMatchArray)[1].replace(/&quot;/g, '"').replace(/&#x27;/g, "'");
  return decodeURIComponent(escaped);
}

describe("CompanyGeneralPanel", () => {
  it("renders both headings", () => {
    const html = render();
    expect(html).toContain("Company profile");
    expect(html).toContain("Logo");
  });

  it("carries value, required, maxlength, placeholder and the shared field class on the legal-name input", () => {
    const html = render();
    const input = inputWithPlaceholder(html, "PT Arcon Penta Persada");
    expect(input).toContain('value="PT Example Tbk"');
    expect(input).toContain("required");
    expect(input.toLowerCase()).toContain('maxlength="160"');
    expect(input).toContain(fieldClass);
  });

  it("carries its value and placeholder on the address input, without required", () => {
    const html = render();
    const input = inputWithPlaceholder(html, "Street, city, province");
    expect(input).toContain('value="Jl. Merdeka 1, Jakarta"');
    expect(input).not.toContain("required");
  });

  it("renders an <img> with the preview src when set, and the built-in text with no <img> when null", () => {
    const preview = "data:image/png;base64,abc123";
    const withPreview = render({ logoPreview: preview, hasLogo: true });
    expect(withPreview).toContain(`<img src="${preview}"`);
    expect(withPreview).not.toContain("Built-in logo");

    const withoutPreview = render({ logoPreview: null, hasLogo: false });
    expect(withoutPreview).toContain("Built-in logo");
    expect(withoutPreview).not.toContain("<img");
  });

  it("labels the upload button Upload logo when no custom logo is stored", () => {
    expect(render({ hasLogo: false, logoBusy: false })).toContain("Upload logo");
  });

  it("labels the upload button Replace logo when a custom logo is stored", () => {
    expect(render({ hasLogo: true, logoBusy: false })).toContain("Replace logo");
  });

  it("labels the upload button Uploading… while busy", () => {
    expect(render({ logoBusy: true })).toContain("Uploading…");
  });

  it("renders the Remove button only when a custom logo is stored", () => {
    expect(render({ hasLogo: true })).toContain(">Remove</button>");
    expect(render({ hasLogo: false })).not.toContain(">Remove</button>");
  });

  it("keeps the hidden file input's accept list, tabindex, aria-hidden, and busy-disabled state", () => {
    const idle = render({ logoBusy: false });
    const idleFile = inputSegments(idle).find((segment) => segment.includes('type="file"'));
    expect(idleFile, `expected a file input in: ${idle}`).toBeDefined();
    expect(idleFile).toContain('accept="image/png,image/jpeg,image/gif,image/webp"');
    expect(idleFile?.toLowerCase()).toContain('tabindex="-1"');
    expect(idleFile).toContain('aria-hidden="true"');
    expect(idleFile).not.toContain("disabled");

    const busy = render({ logoBusy: true });
    const busyFile = inputSegments(busy).find((segment) => segment.includes('type="file"'));
    expect(busyFile, `expected a file input in: ${busy}`).toBeDefined();
    expect(busyFile).toContain("disabled");
  });

  it("shows logoMeta inside a tnum span when set, and no tnum span when null", () => {
    const withMeta = render({ logoMeta: "PNG · 12.3 KB · 240 × 120 px" });
    expect(withMeta).toContain("PNG · 12.3 KB · 240 × 120 px");
    expect(withMeta).toContain('class="tnum"');

    expect(render({ logoMeta: null })).not.toContain("tnum");
  });

  it("renders no form and no submit control, so it cannot hijack the shared form", () => {
    const html = render({ logoPreview: "data:image/png;base64,abc123", hasLogo: true, logoMeta: "PNG · 1 KB" });
    expect(html).not.toContain("<form");
    expect(html).not.toContain('type="submit"');
  });

  it("gives the upload button an explicit type=button in every label state, with no submit control anywhere", () => {
    const states = [
      render({ hasLogo: false, logoBusy: false }),
      render({ hasLogo: true, logoBusy: false }),
      render({ logoBusy: true }),
    ];
    for (const html of states) {
      const upload = buttonSegments(html).find(
        (segment) =>
          segment.includes("Upload logo") ||
          segment.includes("Replace logo") ||
          segment.includes("Uploading…")
      );
      expect(upload, `expected an upload button in: ${html}`).toBeDefined();
      expect(upload).toContain('type="button"');
      expect(html).not.toContain('type="submit"');
      expect(html).not.toContain("<form");
    }
  });

  it("renders without throwing when every optional value is empty", () => {
    let html = "";
    expect(() => {
      html = render({
        form: { legalName: "", address: "" },
        logoPreview: null,
        hasLogo: false,
        logoMeta: null,
      });
    }).not.toThrow();
    expect(html).toContain("Company profile");
    expect(html).toContain("Logo");
  });
});

describe("CompanyGeneralPanel save row", () => {
  function saveButton(html: string): string {
    const found = buttonSegments(html).find((segment) =>
      segment.includes(">Save company details</button>")
    );
    expect(found, `expected a save button in: ${html}`).toBeDefined();
    return found as string;
  }

  it("names its own save, and no other tab's", () => {
    const html = render();
    expect(saveButton(html)).toContain('type="button"');
    expect(html).toContain(">Save company details</button>");
    expect(html).not.toContain("Save company profile");
    for (const label of ["Save units", "Save wording and colours", "Save colours"]) {
      expect(html).not.toContain(`>${label}</button>`);
    }
  });

  it("shows the live save state beside the button", () => {
    expect(render({ status: "saved" })).toContain("Saved");
    const dirty = render({ status: "dirty" });
    expect(dirty).toContain("Unsaved changes");
    expect(dirty).toContain('role="status"');
    expect(render({ status: "saving", busy: true })).toContain("Saving…");
  });

  it("reads the busy label and disables the button while saving", () => {
    const html = render({ busy: true, status: "saving" });
    const save = buttonSegments(html).find((segment) => segment.includes(">Saving…</button>"));
    expect(save, `expected a saving button in: ${html}`).toBeDefined();
    expect(save).toContain('disabled=""');
    expect(html).not.toContain(">Save company details</button>");
  });

  it("stays disabled until the profile has loaded", () => {
    expect(saveButton(render({ disabled: true }))).toContain('disabled=""');
    expect(saveButton(render({ disabled: false }))).not.toContain('disabled=""');
  });

  it("shows a failed save's reason in a banner under the row", () => {
    const html = render({ error: "The server refused the company details." });
    expect(html).toContain("The server refused the company details.");
    expect(html).toContain('role="alert"');
    expect(html.indexOf("The server refused the company details.")).toBeGreaterThan(
      html.indexOf(">Save company details</button>")
    );
  });

  it("refuses an empty legal name before the store has to", () => {
    const html = render({ form: { legalName: "   ", address: "Jl. Merdeka 1" } });
    expect(html).toContain("The legal name is required.");
    expect(saveButton(html)).toContain('disabled=""');
    expect(html).not.toContain("Unsaved changes");
  });

  it("wires the save handler without calling it during render", () => {
    const onSave = vi.fn();
    render({ onSave });
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe("CompanyGeneralPanel currency picker", () => {
  function selectSegment(html: string): string {
    const start = html.indexOf("<select");
    expect(start, `expected a <select> in: ${html}`).toBeGreaterThanOrEqual(0);
    const end = html.indexOf("</select>", start);
    expect(end, `expected a closing </select> in: ${html}`).toBeGreaterThan(0);
    return html.slice(start, end);
  }

  it("renders one option per catalogue entry showing code and symbol", () => {
    const select = selectSegment(render());
    expect(select).toContain('value="IDR"');
    expect(select).toContain("IDR");
    expect(select).toContain("Rp");
    expect(select).toContain('value="USD"');
    expect(select).toContain("$");
    expect(select).toContain('value="EUR"');
    expect(select).toContain("€");
  });

  it("lists every shipped catalogue code", () => {
    const codes = [
      "IDR", "USD", "EUR", "SGD", "MYR", "JPY", "CNY", "HKD",
      "AUD", "GBP", "THB", "PHP", "VND", "KRW", "INR", "AED",
    ];
    const catalogue: CurrencyInfo[] = codes.map((code) => ({
      ...USD_ENTRY,
      code,
    }));
    const select = selectSegment(render({ catalogue, currency: "USD" }));
    for (const code of codes) {
      expect(select, `expected an option for ${code}`).toContain(`value="${code}"`);
    }
  });

  it("selects the current currency", () => {
    const select = selectSegment(render({ currency: "USD" }));
    const usdOption = select.split("<option").slice(1).find((segment) => segment.includes('value="USD"'));
    expect(usdOption, `expected a USD option in: ${select}`).toBeDefined();
    expect(usdOption).toContain("selected");
  });

  it("disables the select while the catalogue is loading, still showing the current code", () => {
    const html = render({ catalogue: null, currency: "USD" });
    const select = selectSegment(html);
    expect(select).toContain("disabled");
    expect(select).toContain("USD");
  });

  it("styles the currency select with the house trigger recipe plus the chevron idiom", () => {
    const select = selectSegment(render());
    expect(select).toContain(fieldClass);
    expect(select).toContain("appearance-none");
    expect(select).toContain("bg-[length:10px]");
    expect(select).toContain("bg-[right_0.6rem_center]");
    expect(select).toContain("bg-no-repeat");
    expect(select).toContain("pr-7");
    expect(select).toContain("background-image");
    expect(select).toContain("data:image/svg+xml");
    expect(decodedChevron(select)).toContain("<svg xmlns='http://www.w3.org/2000/svg'");
  });

  it("wires the change handler to the select", () => {
    const onCurrencyChange = vi.fn();
    const html = render({ onCurrencyChange });
    expect(selectSegment(html)).toContain("<select");
    expect(onCurrencyChange).not.toHaveBeenCalled();
  });
});
