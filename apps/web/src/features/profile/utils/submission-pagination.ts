export const submissionPageSizes = [6, 10, 25, 50] as const;
export function submissionPageCount(total: number, pageSize: number) {
  if (
    !Number.isSafeInteger(total) ||
    total < 0 ||
    !Number.isSafeInteger(pageSize) ||
    pageSize < 1
  )
    return null;
  return Math.ceil(total / pageSize);
}
export function historyNeedsReset(
  page: number,
  baselineTotal: number | undefined,
  total: number,
  totalPages: number,
  items: number,
) {
  return (
    page > 1 &&
    ((baselineTotal !== undefined && baselineTotal !== total) ||
      page > totalPages ||
      items === 0)
  );
}
