export interface NoteParagraph {
  blocks: NoteBlock[];
}

export type NoteBlock =
  | { kind: "list"; items: string[] }
  | { kind: "para"; text: string };

export interface VersionNotes {
  version: string;
  sections: { title: string; body: NoteParagraph }[];
}

function parseSemver(value: string): [number, number, number] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(value.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  }
  return 0;
}

export function isReleaseVersion(value: string): boolean {
  return parseSemver(value) !== null;
}

function parseBlocks(body: string): NoteBlock[] {
  const blocks: NoteBlock[] = [];
  let list: string[] = [];
  let paragraph: string[] = [];

  const flushList = () => {
    if (list.length > 0) blocks.push({ kind: "list", items: list });
    list = [];
  };
  const flushParagraph = () => {
    if (paragraph.length > 0) blocks.push({ kind: "para", text: paragraph.join(" ") });
    paragraph = [];
  };

  for (const raw of body.split("\n")) {
    const line = raw.trim();
    if (line === "") {
      flushParagraph();
      flushList();
      continue;
    }
    const bullet = /^[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      flushParagraph();
      list.push(bullet[1].trim());
      continue;
    }
    if (list.length > 0 && /^\s/.test(raw)) {
      list[list.length - 1] += " " + line;
      continue;
    }
    flushList();
    paragraph.push(line);
  }
  flushParagraph();
  flushList();
  return blocks;
}

export function parseChangelog(raw: string): VersionNotes[] {
  const versions: VersionNotes[] = [];
  const blocks = raw.split(/^## \[/m).slice(1);
  for (const block of blocks) {
    const head = /^([^\]]+)\]/.exec(block);
    if (!head) continue;
    const version = head[1].trim();
    const sections: VersionNotes["sections"] = [];
    for (const part of block.split(/^### /m).slice(1)) {
      const newline = part.indexOf("\n");
      const title = (newline < 0 ? part : part.slice(0, newline)).trim();
      const body = newline < 0 ? "" : part.slice(newline + 1);
      if (title !== "") sections.push({ title, body: { blocks: parseBlocks(body) } });
    }
    versions.push({ version, sections });
  }
  return versions;
}

export type InlineNode =
  | { kind: "text"; value: string }
  | { kind: "bold" | "italic" | "code"; value: string }
  | { kind: "link"; url: string; label: InlineNode[] };

function safeUrl(raw: string): string | null {
  const url = raw.trim();
  if (!/^https:\/\//i.test(url) && !/^mailto:/i.test(url)) return null;
  if (/[\u0000-\u001f\u007f]/.test(url)) return null;
  return url;
}

function inlinePattern(): RegExp {
  return /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\n]+\*)|(\[[^\]\n]+\]\([^)\s]+\))/g;
}

export function parseInline(text: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  let last = 0;
  const pattern = inlinePattern();
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) {
      nodes.push({ kind: "text", value: text.slice(last, match.index) });
    }
    last = match.index + match[0].length;
    const token = match[0];

    if (token.startsWith("`")) {
      nodes.push({ kind: "code", value: token.slice(1, -1) });
    } else if (token.startsWith("**")) {
      nodes.push({ kind: "bold", value: token.slice(2, -2) });
    } else if (token.startsWith("*")) {
      nodes.push({ kind: "italic", value: token.slice(1, -1) });
    } else {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      const url = link ? safeUrl(link[2]) : null;
      if (link && url) {
        nodes.push({ kind: "link", url, label: parseInline(link[1]) });
      } else {
        nodes.push({ kind: "text", value: token });
      }
    }
  }
  if (last < text.length) nodes.push({ kind: "text", value: text.slice(last) });
  return nodes;
}

export function inlineToText(nodes: InlineNode[]): string {
  return nodes
    .map((node) => {
      switch (node.kind) {
        case "text":
        case "bold":
        case "italic":
        case "code":
          return node.value;
        case "link":
          return inlineToText(node.label);
      }
    })
    .join("");
}

export function blockToText(block: NoteBlock): string {
  return block.kind === "list"
    ? block.items.map((item) => inlineToText(parseInline(item))).join(" ")
    : inlineToText(parseInline(block.text));
}
