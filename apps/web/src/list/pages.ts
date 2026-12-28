export const PAGE_SIZE = 20;

/** The page to show: a list can shrink while one of its invoices is open. */
export const clampPage = (page: number, total: number): number =>
  Math.min(page, Math.max(1, Math.ceil(total / PAGE_SIZE)));
