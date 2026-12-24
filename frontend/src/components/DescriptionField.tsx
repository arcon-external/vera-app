import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type ChangeEvent,
  type Ref,
  type TextareaHTMLAttributes,
} from "react";

/**
 * Removes CR and LF exactly as a one-line `<input>` sanitises its value, so a
 * description typed here is byte-for-byte what the old input would have held
 * (descriptions are signed and printed). Nothing else is touched.
 */
export function stripLineBreaks(value: string): string {
  return value.replace(/[\r\n]/g, "");
}

export type DescriptionFieldProps = Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  "value" | "defaultValue" | "onChange" | "rows"
> & {
  value: string;
  onValueChange: (value: string) => void;
  ref?: Ref<HTMLTextAreaElement>;
  /** data-* hooks (grid cell, invalid field) pass straight through. */
  [data: `data-${string}`]: string | number | undefined;
};

/**
 * #739: a line or sub-item description that wraps instead of clipping. It is
 * a one-row textarea that grows with its text (from scrollHeight, because
 * macOS WKWebView has no CSS field-sizing), but its value is always a single
 * line. It never handles a key itself: the editor's grid handler stays the
 * only owner of Enter and the arrows. A bare line break (Enter, Shift+Enter,
 * an IME commit) is cancelled before it lands; one arriving inside pasted or
 * dropped text is stripped on change with the caret kept in place.
 */
export function DescriptionField({
  value,
  onValueChange,
  ref,
  className,
  ...rest
}: DescriptionFieldProps) {
  const own = useRef<HTMLTextAreaElement | null>(null);

  const setRefs = useCallback(
    (el: HTMLTextAreaElement | null) => {
      own.current = el;
      if (typeof ref === "function") ref(el);
      else if (ref) ref.current = el;
    },
    [ref]
  );

  const fit = useCallback(() => {
    const el = own.current;
    if (!el) return;
    // Back to the natural one row first; grow only when the text needs more.
    // An empty field stays one row even if its placeholder would wrap.
    el.style.height = "";
    if (el.value === "" || el.scrollHeight <= el.clientHeight) return;
    const border = el.offsetHeight - el.clientHeight;
    el.style.height = `${el.scrollHeight + border}px`;
  }, []);

  useLayoutEffect(fit, [value, fit]);

  useEffect(() => {
    const el = own.current;
    if (!el) return;
    const onBeforeInput = (event: InputEvent) => {
      if (event.inputType === "insertLineBreak" || event.inputType === "insertParagraph") {
        event.preventDefault();
      }
    };
    el.addEventListener("beforeinput", onBeforeInput);
    let alive = true;
    // A column that narrows or widens rewraps the text; so does a late font.
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => fit());
    observer?.observe(el);
    document.fonts?.ready.then(() => {
      if (alive) fit();
    });
    return () => {
      alive = false;
      el.removeEventListener("beforeinput", onBeforeInput);
      observer?.disconnect();
    };
  }, [fit]);

  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const raw = event.target.value;
    const clean = stripLineBreaks(raw);
    if (clean !== raw) {
      // Write the clean text back before React sees it, so the caret stays
      // after what was inserted instead of jumping to the end.
      const el = event.target;
      const caret = stripLineBreaks(raw.slice(0, el.selectionStart ?? raw.length)).length;
      el.value = clean;
      el.setSelectionRange(caret, caret);
    }
    onValueChange(clean);
  };

  return (
    <textarea
      {...rest}
      ref={setRefs}
      className={`block resize-none overflow-hidden ${className ?? ""}`.trim()}
      rows={1}
      value={value}
      onChange={handleChange}
    />
  );
}
