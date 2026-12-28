/** Null when the invoice is not in the list, such as one opened straight from a link. */
export function neighbours(ids: number[], id: number, unsaved: boolean) {
  const at = ids.indexOf(id);
  if (at < 0) return null;
  return { previous: unsaved ? null : (ids[at - 1] ?? null), next: unsaved ? null : (ids[at + 1] ?? null) };
}

const DONE: Record<string, string> = {
  submit: 'Submitted for approval.',
  approve: 'Approved.',
  reject: 'Rejected.',
  discard: 'Discarded.',
};

/** What to say on the list after an action, or null to stay on the invoice. */
export const doneMessage = (action: string): string | null => DONE[action] ?? null;
