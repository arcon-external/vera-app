import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const exts = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".css"]);

function trackedTargetFiles() {
  const out = execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard"],
    { encoding: "utf8" }
  );
  const seen = new Set();
  return out
    .split("\n")
    .map((l) => l.trim())
    .filter((p) => {
      if (!p || seen.has(p)) return false;
      seen.add(p);
      if (p.startsWith("frontend/wailsjs/")) return false;
      if (p.startsWith("frontend/dist/")) return false;
      if (p.includes("node_modules/")) return false;
      const ext = path.extname(p).toLowerCase();
      if (!exts.has(ext)) return false;
      return (
        p.startsWith("frontend/src/") ||
        /^frontend\/[^/]+\.(ts|js|mjs|cjs|css)$/.test(p) ||
        p.startsWith("scripts/")
      );
    });
}

function scanCSSComments(src) {
  const found = [];
  let inStr = "";
  let line = 1;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === "\n") {
      line++;
      continue;
    }
    if (inStr) {
      if (ch === "\\" && i + 1 < src.length) {
        if (src[i + 1] === "\n") line++;
        i++;
        continue;
      }
      if (ch === inStr) inStr = "";
      continue;
    }
    if (ch === "'" || ch === '"') {
      inStr = ch;
      continue;
    }
    if (ch === "/" && src[i + 1] === "*") {
      const start = i;
      const startLine = line;
      i += 2;
      while (i + 1 < src.length && !(src[i] === "*" && src[i + 1] === "/")) {
        if (src[i] === "\n") line++;
        i++;
      }
      i = Math.min(src.length, i + 2);
      found.push({ start, end: i, line: startLine, kind: "block" });
      i--;
    }
  }
  return found;
}

function isIdentChar(ch) {
  return /[A-Za-z0-9_$]/.test(ch);
}

function prevNonSpaceToken(src, idx) {
  let j = idx - 1;
  while (j >= 0 && /\s/.test(src[j])) j--;
  if (j < 0) return { tok: "", prevChar: "" };
  if (isIdentChar(src[j])) {
    let k = j;
    while (k >= 0 && isIdentChar(src[k])) k--;
    return { tok: src.slice(k + 1, j + 1), prevChar: src[k] || "" };
  }
  if ((src[j] === "+" || src[j] === "-") && src[j - 1] === src[j]) {
    return { tok: src[j] + src[j], prevChar: src[j - 2] || "" };
  }
  return { tok: src[j], prevChar: src[j - 1] || "" };
}

const regexPrevKeywords = new Set([
  "",
  "return",
  "case",
  "throw",
  "in",
  "of",
  "typeof",
  "void",
  "delete",
  "new",
  "await",
  "yield",
  "else",
  "do",
  "instanceof",
]);

function canStartRegex(src, idx) {
  const { tok } = prevNonSpaceToken(src, idx);
  if (tok === "++" || tok === "--" || tok === ">") return false;
  if (regexPrevKeywords.has(tok)) return true;
  if (tok === ")") {
    return false;
  }
  if (tok.length === 1 && "([{:;,=!?&|+-*%^~<".includes(tok)) return true;
  return false;
}

function tryConsumeRegex(src, i) {
  if (src[i + 1] === "/" || src[i + 1] === "*") return -1;
  let j = i + 1;
  let inClass = false;
  while (j < src.length && src[j] !== "\n") {
    if (src[j] === "\\") {
      j += 2;
      continue;
    }
    if (src[j] === "[") {
      inClass = true;
      j++;
      continue;
    }
    if (src[j] === "]") {
      inClass = false;
      j++;
      continue;
    }
    if (src[j] === "/" && !inClass) {
      if (src[j + 1] === "/") return -1;
      j++;
      while (j < src.length && /[a-z]/i.test(src[j])) j++;
      return j;
    }
    j++;
  }
  return -1;
}

function scanComments(src, isTSX) {
  const found = [];
  let i = 0;
  let line = 1;
  const tplStack = [];

  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];

    if (tplStack.length > 0 && tplStack[tplStack.length - 1].mode === "tpl") {
      if (ch === "\\") {
        if (next === "\n") line++;
        i += 2;
        continue;
      }
      if (ch === "`") {
        tplStack.pop();
        i++;
        continue;
      }
      if (ch === "$" && next === "{") {
        tplStack.push({ mode: "expr", depth: 0 });
        i += 2;
        continue;
      }
      if (ch === "\n") line++;
      i++;
      continue;
    }

    if (ch === "\n") {
      line++;
      i++;
      continue;
    }

    if (ch === "'" || ch === '"') {
      const q = ch;
      if (isTSX && q === "'") {
        const before = i > 0 ? src[i - 1] : "";
        const after = i + 1 < src.length ? src[i + 1] : "";
        if (/[A-Za-z0-9]/.test(before) && /[A-Za-z]/.test(after)) {
          i++;
          continue;
        }
      }
      i++;
      while (i < src.length) {
        if (src[i] === "\\") {
          if (src[i + 1] === "\n") line++;
          i += 2;
          continue;
        }
        if (src[i] === "\n") {
          line++;
          i++;
          break;
        }
        if (src[i] === q) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }

    if (ch === "`") {
      tplStack.push({ mode: "tpl", depth: 0 });
      i++;
      continue;
    }

    if (tplStack.length > 0 && tplStack[tplStack.length - 1].mode === "expr") {
      if (ch === "{") {
        tplStack[tplStack.length - 1].depth++;
        i++;
        continue;
      }
      if (ch === "}") {
        if (tplStack[tplStack.length - 1].depth === 0) {
          tplStack.pop();
        } else {
          tplStack[tplStack.length - 1].depth--;
        }
        i++;
        continue;
      }
    }

    if (ch === "/" && next === "/") {
      const start = i;
      const startLine = line;
      i += 2;
      while (i < src.length && src[i] !== "\n") i++;
      found.push({ start, end: i, line: startLine, kind: "line" });
      continue;
    }

    if (ch === "/" && next === "*") {
      const start = i;
      const startLine = line;
      i += 2;
      while (i + 1 < src.length && !(src[i] === "*" && src[i + 1] === "/")) {
        if (src[i] === "\n") line++;
        i++;
      }
      i = Math.min(src.length, i + 2);
      found.push({ start, end: i, line: startLine, kind: "block" });
      continue;
    }

    if (ch === "/" && canStartRegex(src, i)) {
      if (!isTSX || (next !== ">" && src[i - 1] !== "<")) {
        const end = tryConsumeRegex(src, i);
        if (end > 0) {
          i = end;
          continue;
        }
      }
    }

    i++;
  }
  return found;
}

const files = trackedTargetFiles();
const violations = [];
for (const file of files) {
  if (!fs.existsSync(file)) continue;
  const src = fs.readFileSync(file, "utf8");
  const isCSS = file.endsWith(".css");
  const isTSX = file.endsWith(".tsx") || file.endsWith(".jsx");
  const comments = isCSS ? scanCSSComments(src) : scanComments(src, isTSX);
  for (const c of comments) {
    const snippet = src.slice(c.start, Math.min(c.end, c.start + 60)).replace(/\n/g, " ");
    violations.push(`${file}:${c.line}: ${snippet}`);
  }
}

if (violations.length > 0) {
  const shown = violations.slice(0, 50);
  console.error(`found ${violations.length} JS/TS/CSS comment violation(s):`);
  for (const v of shown) console.error(v);
  process.exit(1);
}
console.log(`check-ts-comments OK: ${files.length} file(s) clean`);
