/** Adds the drawn pages that are not shown yet. More can arrive after the view is enlarged. */
export function appendNewPages<T>(drawn: T[], shown: number, add: (page: T) => void): void {
  drawn.slice(shown).forEach(add);
}
