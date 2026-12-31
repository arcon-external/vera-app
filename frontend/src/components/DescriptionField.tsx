import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type ChangeEvent,
  type Ref,
  type TextareaHTMLAttributes,
} from "react";

export function stripLineBreaks(value: string): string {
  return value.replace(/[\r\n]/g, "");
}

export function fitDescriptionHeight(el: HTMLTextAreaElement): void {
  el.style.height = "";
  if (el.value === "" || el.scrollHeight <= el.clientHeight) return;
  const border = el.offsetHeight - el.clientHeight;
  el.style.height = `${el.scrollHeight + border}px`;
}

export type DescriptionFieldProps = Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  "value" | "defaultValue" | "onChange" | "rows"
> & {
  value: string;
  onValueChange: (value: string) => void;
  ref?: Ref<HTMLTextAreaElement>;
  [data: `data-${string}`]: string | number | undefined;
};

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
    if (own.current) fitDescriptionHeight(own.current);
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
      className={`block resize-none overflow-hidden placeholder:truncate ${className ?? ""}`.trim()}
      rows={1}
      value={value}
      onChange={handleChange}
    />
  );
}
