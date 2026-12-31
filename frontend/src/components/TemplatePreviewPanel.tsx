import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import { DownloadTemplateSample, PreviewTemplateHTML } from "@backend/backend/Quotation";
import { isCompleteHex, type CompanyTheme } from "../company";
import { serializeCompanyLabels, type CompanyLabelEntry } from "../companyLabels";
import { errorMessage } from "../errors";
import { Badge, Button, Card, SectionHeading, StatusBanner } from "./ui";

export function templatePreviewColors(theme: CompanyTheme): [string, string, string, string] {
  return [theme.qDeep.trim(), theme.qAccent.trim(), theme.qSoft.trim(), theme.qInk.trim()];
}

export function templatePreviewArgs(
  labels: CompanyLabelEntry[],
  theme: CompanyTheme
): [CompanyLabelEntry[], string, string, string, string] {
  return [labels, ...templatePreviewColors(theme)];
}

export function templatePreviewColorError(theme: CompanyTheme): string | null {
  const names: [string, string][] = [
    ["Deep", theme.qDeep.trim()],
    ["Accent", theme.qAccent.trim()],
    ["Soft", theme.qSoft.trim()],
    ["Ink", theme.qInk.trim()],
  ];
  for (const [name, value] of names) {
    if (value !== "" && !isCompleteHex(value)) {
      return name;
    }
  }
  return null;
}

export function templatePreviewFingerprint(
  labels: CompanyLabelEntry[] | null,
  theme: CompanyTheme
): string {
  if (labels === null) return "";
  return `${serializeCompanyLabels(labels)}\n${templatePreviewColors(theme).join("\n")}`;
}

export function templatePreviewRefresh(
  renderedFingerprint: string,
  labels: CompanyLabelEntry[] | null,
  theme: CompanyTheme
): string | null {
  const fingerprint = templatePreviewFingerprint(labels, theme);
  if (fingerprint === "" || fingerprint === renderedFingerprint) return null;
  return fingerprint;
}

export function templatePreviewLabelsReady(labels: CompanyLabelEntry[] | null): boolean {
  return labels !== null;
}

export function templatePreviewErrorDetail(err: unknown): string {
  return errorMessage(err, "").trim();
}

type RenderedArgs = [CompanyLabelEntry[], string, string, string, string];

export function TemplatePreviewPanel(props: {
  labels: CompanyLabelEntry[] | null;
  theme: CompanyTheme;
  refreshKey: number;
}): JSX.Element {
  const { labels, theme, refreshKey } = props;
  const [html, setHtml] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [savedPath, setSavedPath] = useState("");
  const [downloading, setDownloading] = useState(false);
  const rendered = useRef<RenderedArgs | null>(null);
  const latest = useRef({ labels, theme });
  latest.current = { labels, theme };
  const labelsReady = templatePreviewLabelsReady(labels);
  const request = useRef(0);

  useEffect(() => {
    const { labels: current, theme: draft } = latest.current;
    if (current === null) {
      setError("The document wording is still loading.");
      setLoading(false);
      return;
    }
    const bad = templatePreviewColorError(draft);
    if (bad !== null) {
      setError(`The Quotation ${bad} colour is not a complete hex. Fix it to refresh the preview.`);
      setLoading(false);
      return;
    }
    const id = ++request.current;
    setLoading(true);
    setError("");
    const args = templatePreviewArgs(current, draft);
    PreviewTemplateHTML(...args)
      .then((document) => {
        if (id !== request.current) return;
        setHtml(document);
        rendered.current = args;
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (id !== request.current) return;
        console.error("PreviewTemplateHTML failed", err);
        const detail = templatePreviewErrorDetail(err);
        setError(
          detail === ""
            ? "We couldn't render the preview. The last good preview stays below."
            : `We couldn't render the preview: ${detail}. The last good preview stays below.`
        );
        setLoading(false);
      });
  }, [refreshKey, labelsReady]);

  const download = useCallback(async () => {
    const args = rendered.current;
    if (downloading || args === null) return;
    setDownloading(true);
    setSavedPath("");
    try {
      const path = (await DownloadTemplateSample(...args)) as string;
      setSavedPath(`Sample saved to ${path}.`);
    } catch (err: unknown) {
      console.error("DownloadTemplateSample failed", err);
      const detail = templatePreviewErrorDetail(err);
      setError(detail === "" ? "We couldn't save the sample." : `We couldn't save the sample: ${detail}`);
    } finally {
      setDownloading(false);
    }
  }, [downloading]);

  return (
    <Card className="p-5">
      <SectionHeading
        title="Template preview"
        action={
          error && html === "" ? (
            <Badge tone="neutral">Preview failed</Badge>
          ) : loading ? (
            <Badge tone="internal">Rendering…</Badge>
          ) : (
            <Badge tone="success">Live</Badge>
          )
        }
      />
      <p className="max-w-2xl text-body text-ink-600">
        The sample quotation as it prints right now, with the wording and
        colours below typed but not yet saved. It re-renders when you leave a
        field or press Enter, never while you type.
      </p>
      {error ? (
        <div className="mt-4">
          <StatusBanner tone={html === "" ? "danger" : "info"}>{error}</StatusBanner>
        </div>
      ) : null}
      <div className="mt-4 bg-paper-muted p-3 lg:p-5">
        {html === "" ? (
          <div className="h-48 animate-pulse rounded-xl bg-paper-subtle" aria-label="Loading template preview" />
        ) : (
          <iframe
            title="Template sample preview"
            srcDoc={html}
            sandbox=""
            className="h-[min(760px,72vh)] min-h-[420px] w-full border-0 bg-white shadow-card"
          />
        )}
      </div>
      <p className="mt-3 max-w-2xl text-caption leading-relaxed text-ink-400">
        A two-page sample with a fake quote number. Its QR points at a code
        that does not verify, so it can never be mistaken for a document.
      </p>
      <p className="mt-3 max-w-2xl text-caption leading-relaxed text-ink-400">
        The preview is the document's own HTML: the template the print engine
        runs, shown as it executes. Download sample saves the real PDF bytes
        for the same draft.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button variant="secondary" onClick={() => void download()} busy={downloading} disabled={rendered.current === null}>
          {downloading ? "Preparing…" : "Download sample"}
        </Button>
        {savedPath ? (
          <span className="text-caption leading-relaxed text-ink-500">{savedPath}</span>
        ) : null}
      </div>
    </Card>
  );
}
