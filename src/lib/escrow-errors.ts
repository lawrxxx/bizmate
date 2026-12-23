/** Mirrors the Error enum in contracts/escrow/src/lib.rs. */
export const CONTRACT_ERRORS: Record<number, string> = {
  1: "JobExists", 2: "JobNotFound", 3: "InvalidAmount", 4: "InvalidLimits", 5: "InvalidDeadline", 6: "WrongStatus",
  7: "PaymentExists", 8: "PaymentNotFound", 9: "PaymentAlreadyReturned", 10: "PayeeNotAllowed",
  11: "OverPaymentLimit", 12: "OverSpendLimit", 13: "NotAllowed", 14: "TooEarly", 15: "Paused",
};
/** The escrow's own reason for refusing a simulated call, or null when something else went wrong. */
export function escrowError(error: string): string | null {
  const code = /Error\(Contract, #(\d+)\)/.exec(error);
  return code ? CONTRACT_ERRORS[Number(code[1])] ?? null : null;
}
