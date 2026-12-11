/**
 * Mid-turn web chat steer gate.
 *
 * After a reply lands, React `busy === "chat"` can lag one frame while the
 * turn base is already cleared. Soft acks (“Cool” / “Thanks”) typed in that
 * window must become a new send — not an early return that leaves the composer stuck.
 */
export function shouldSteerInFlightChat(
  chatInFlight: boolean,
  hasTurnBase: boolean,
): boolean {
  return chatInFlight && hasTurnBase;
}
