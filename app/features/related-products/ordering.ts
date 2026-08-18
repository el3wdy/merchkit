export function isStaleEvent(
  incomingAt: Date | null,
  existingAt: Date | null,
): boolean {
  if (!incomingAt || !existingAt) return false;
  return incomingAt.getTime() < existingAt.getTime();
}
