// Compare displayed draft values before trimming or converting them. Unchanged
// imported whitespace and local datetime representations are not edit intent.
export function changedDraftFields<Draft extends object, Patch extends object>(
  draft: Draft,
  initial: Draft,
  normalized: Patch,
): Patch {
  const changes = { ...normalized };
  for (const key of Object.keys(changes) as (keyof Patch & string)[]) {
    if (key in draft && key in initial &&
      Object.is(Reflect.get(draft, key), Reflect.get(initial, key))) {
      delete changes[key];
    }
  }
  return changes;
}

// What an inline editor in job details tells the panel, so Close can decide
// whether to close, ask to discard, or wait for a save.
export type InlineEditorState = "closed" | "clean" | "dirty" | "saving";

export function getInlineEditorState(draft: unknown, initial: unknown, saving: boolean): InlineEditorState {
  if (saving) return "saving";
  if (draft === null || draft === undefined) return "closed";
  // A field typed into and cleared again counts as unchanged.
  const comparable = (value: unknown) => JSON.stringify(value, (_key, field) => (field === "" ? undefined : field));
  return comparable(draft) === comparable(initial) ? "clean" : "dirty";
}

// Blank or whitespace-only text is saved as "not set".
export function trimOptional(value?: string) {
  const trimmed = value?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : undefined;
}
