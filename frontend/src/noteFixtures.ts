export interface NoteDomFixture {
  readonly name: string;
  readonly html: string;
  readonly source: string;
}

export const TOP_LEVEL_LIST: NoteDomFixture = {
  name: "a top-level bullet list",
  html: "<ul><li>First item</li><li>Second item</li></ul>",
  source: "- First item\n- Second item",
};

export const LIST_INSIDE_BLOCK: NoteDomFixture = {
  name: "a bullet list inside a contenteditable block (#550)",
  html: "<div><ul><li>one</li><li>two</li></ul></div>",
  source: "- one\n- two",
};

export const TEXT_AROUND_LIST: NoteDomFixture = {
  name: "text before and after a nested list",
  html: "<div>Intro<div><ul><li>one</li><li>two</li></ul></div>Tail</div>",
  source: "Intro\n\n- one\n- two\n\nTail",
};

export const EMPTY_LIST: NoteDomFixture = {
  name: "an empty bullet list",
  html: "<div><ul><li><br></li></ul></div>",
  source: "",
};

export const NOTE_DOM_FIXTURES: readonly NoteDomFixture[] = [
  TOP_LEVEL_LIST,
  LIST_INSIDE_BLOCK,
  TEXT_AROUND_LIST,
  EMPTY_LIST,
];
