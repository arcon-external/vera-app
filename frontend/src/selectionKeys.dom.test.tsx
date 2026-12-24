// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { isEditableTarget } from "./selectionKeys";

afterEach(() => {
  document.body.innerHTML = "";
});

function make(html: string): HTMLElement {
  document.body.innerHTML = html;
  return document.body.firstElementChild as HTMLElement;
}

describe("isEditableTarget", () => {
  it("is true for text inputs, textarea, select and contenteditable", () => {
    expect(isEditableTarget(make('<input type="text">'))).toBe(true);
    expect(isEditableTarget(make("<input>"))).toBe(true);
    expect(isEditableTarget(make('<input type="number">'))).toBe(true);
    expect(isEditableTarget(make("<textarea></textarea>"))).toBe(true);
    expect(isEditableTarget(make("<select></select>"))).toBe(true);
    const editable = make("<div></div>");
    Object.defineProperty(editable, "isContentEditable", { value: true });
    expect(isEditableTarget(editable)).toBe(true);
  });

  it("is false for checkboxes, buttons and plain elements", () => {
    expect(isEditableTarget(make('<input type="checkbox">'))).toBe(false);
    expect(isEditableTarget(make('<input type="radio">'))).toBe(false);
    expect(isEditableTarget(make("<button></button>"))).toBe(false);
    expect(isEditableTarget(make("<div></div>"))).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});
