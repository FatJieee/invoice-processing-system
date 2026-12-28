/** Up to two first letters, for the square or circle beside a name. */
export const initials = (name: string | null): string =>
  name?.trim().split(/\s+/).slice(0, 2).map((word) => word[0]!.toUpperCase()).join('') || '?';
