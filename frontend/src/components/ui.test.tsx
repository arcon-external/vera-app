import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  Button,
  Field,
  TextAreaField,
  fieldClass,
} from "./ui";

// Pin for issue #365: Button must emit type="button" by default, so no call
// site can submit a form by accident.
//
// The suite runs in node with no DOM (see vitest.config.ts), so Button is
// rendered to a string and asserted on as markup -- the same house pattern as
// CompanyGeneralPanel.test.tsx. That is a behavioural pin, not a source scan:
// renderToString prints the attributes React will actually set on the node,
// so `type` in the output is the button's real type. The default used to be
// HTML's own (submit), which is exactly the trap #338 and #342 fell into.

/** The first `<button ...>` opening tag in the markup. Throws when the
 *  component rendered no button, so a component that stops rendering one
 *  fails loudly rather than matching nothing. */
function buttonTag(html: string): string {
  const match = /<button\b[^>]*>/.exec(html);
  if (!match) throw new Error(`no <button> in rendered markup: ${html}`);
  return match[0];
}

describe("Button's type default (issue #365)", () => {
  it("renders type=button when no type is given", () => {
    const tag = buttonTag(renderToString(<Button onClick={() => {}}>Save draft</Button>));
    expect(tag).toContain('type="button"');
  });

  it("keeps type=button inside a form, where the HTML default would submit it", () => {
    // The two bites from #342/#338 were both a typeless Button inside a form.
    const html = renderToString(
      <form onSubmit={() => {}}>
        <Button variant="ghost">Cancel</Button>
      </form>,
    );
    expect(buttonTag(html)).toContain('type="button"');
  });

  it("passes an explicit type=submit through untouched", () => {
    const tag = buttonTag(renderToString(<Button type="submit">Create client</Button>));
    expect(tag).toContain('type="submit"');
    expect(tag).not.toContain('type="button"');
  });

  it("passes an explicit type=reset through untouched", () => {
    const tag = buttonTag(renderToString(<Button type="reset">Reset</Button>));
    expect(tag).toContain('type="reset"');
    expect(tag).not.toContain('type="button"');
  });

  it("still spreads the remaining button props, so the default is not a wall", () => {
    const tag = buttonTag(
      renderToString(
        <Button disabled aria-label="Dismiss" name="dismiss">
          Dismiss
        </Button>,
      ),
    );
    expect(tag).toContain('type="button"');
    expect(tag).toContain("disabled=");
    expect(tag).toContain('aria-label="Dismiss"');
    expect(tag).toContain('name="dismiss"');
  });
});

// ---------------------------------------------------------------------------
// Shared Field / TextAreaField invalid state (rc3 C8).
// ---------------------------------------------------------------------------

const OLD_FIELD_CLASS =
  "w-full rounded-md border border-rule bg-white px-3 py-2 text-body text-ink-900 outline-hidden transition placeholder:text-ink-300 hover:border-ink-300 focus:border-accent-400 focus:ring-2 focus:ring-accent-500/20";

/** Verbatim copy of the pre-rc3 Field that lived inside PurchaseOrderEditor.tsx. */
function OldField({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  onBlur,
  onFocus,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: "text" | "date" | "email" | "number";
  placeholder?: string;
  onBlur?: () => void;
  onFocus?: () => void;
}) {
  return (
    <label className="grid gap-1.5">
      <span className="text-small font-medium text-ink-700">{label}</span>
      <input
        type={type}
        aria-label={label}
        className={OLD_FIELD_CLASS}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        onFocus={onFocus}
      />
    </label>
  );
}

/** Verbatim copy of the pre-rc3 TextAreaField that lived inside PurchaseOrderEditor.tsx. */
function OldTextAreaField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="grid gap-1.5">
      <span className="text-small font-medium text-ink-700">{label}</span>
      <textarea
        aria-label={label}
        className={`${OLD_FIELD_CLASS} min-h-20 resize-y`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

describe("Field default markup parity (rc3 C8)", () => {
  it("keeps the old markup byte-identical for a plain text field", () => {
    const props = { label: "Contact phone", value: "0812", onChange: () => {} };
    expect(renderToString(<Field {...props} />)).toBe(
      renderToString(<OldField {...props} />),
    );
  });

  it("keeps the old markup byte-identical for an email field with placeholder and handlers", () => {
    const props = {
      label: "Contact email",
      type: "email" as const,
      value: "a@b.c",
      placeholder: "name@company.com",
      onChange: () => {},
      onBlur: () => {},
      onFocus: () => {},
    };
    expect(renderToString(<Field {...props} />)).toBe(
      renderToString(<OldField {...props} />),
    );
  });

  it("keeps the TextAreaField markup byte-identical", () => {
    const props = {
      label: "Billing address",
      value: "Jl. Example 1\nJakarta",
      onChange: () => {},
    };
    expect(renderToString(<TextAreaField {...props} />)).toBe(
      renderToString(<OldTextAreaField {...props} />),
    );
  });

  it("keeps fieldClass unchanged", () => {
    expect(fieldClass).toBe(OLD_FIELD_CLASS);
  });
});

describe("Field / TextAreaField invalid state (rc3 C8)", () => {
  it("marks an invalid Field with aria, danger classes, data attribute and message", () => {
    const html = renderToString(
      <Field
        label="Contact email"
        value="bad"
        onChange={() => {}}
        invalid
        errorMessage="Enter a valid email."
      />,
    );
    expect(html).toContain('data-invalid-field="Contact email"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain("border-danger-400");
    expect(html).toContain("focus:ring-danger-400/30");
    expect(html).toContain("text-caption text-danger-600");
    expect(html).toContain("Enter a valid email.");
    expect(html).toContain("<svg");
    const describedBy = /aria-describedby="([^"]+)"/.exec(html)?.[1];
    expect(describedBy).toBeTruthy();
    expect(html).toContain(`id="${describedBy}"`);
  });

  it("uses a caller-supplied errorId for the message and describedby", () => {
    const html = renderToString(
      <Field
        label="Customer PO number"
        value=""
        onChange={() => {}}
        invalid
        errorMessage="Enter the customer PO number."
        errorId="po-number-error"
      />,
    );
    expect(html).toContain('id="po-number-error"');
    expect(html).toContain('aria-describedby="po-number-error"');
  });

  it("marks an invalid TextAreaField the same way", () => {
    const html = renderToString(
      <TextAreaField
        label="Billing address"
        value=""
        onChange={() => {}}
        invalid
        errorMessage="Enter a billing address."
      />,
    );
    expect(html).toContain('data-invalid-field="Billing address"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain("border-danger-400");
    expect(html).toContain("focus:ring-danger-400/30");
    expect(html).toContain("text-caption text-danger-600");
    expect(html).toContain("Enter a billing address.");
    expect(html).toContain('aria-describedby="field-error-billing-address"');
  });

  it("does not render a message or describedby when valid", () => {
    const html = renderToString(
      <Field
        label="Contact phone"
        value="0812"
        onChange={() => {}}
        errorMessage="Ignored while valid."
      />,
    );
    expect(html).not.toContain("aria-invalid");
    expect(html).not.toContain("aria-describedby");
    expect(html).not.toContain("data-invalid-field");
    expect(html).not.toContain("Ignored while valid.");
  });
});
