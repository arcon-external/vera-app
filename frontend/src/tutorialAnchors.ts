export const QUOTE_BAR_REVEAL = "quote-bar";
export const QUOTE_BAR_CHOICE_REVEAL = "quote-bar-choice";
export const QUOTE_BAR_RESOLVED_EVENT = "po-tutorial-quote-resolved";

export const FEATURES_TUTORIAL_ADVANCE_EVENT = "vera:features-tutorial-advance";

export function emitFeaturesTutorialAdvance(key: string): void {
  window.dispatchEvent(
    new CustomEvent(FEATURES_TUTORIAL_ADVANCE_EVENT, { detail: { key } })
  );
}
