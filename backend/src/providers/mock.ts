import { VerificationInput, VerificationKind, VerificationProvider } from "./types";
export class MockProvider implements VerificationProvider {
  async verify(kind: VerificationKind, input: VerificationInput) {
    if (!input.consent) throw new Error("Explicit consent is required");
    const subject = kind === "aadhaar" ? `XXXX-XXXX-${input.aadhaarLast4 || "0000"}` :
      kind === "pan" ? `XXXXX${(input.pan || "ABCDE1234F").slice(-5, -1)}X` :
      kind === "bank" ? `Account ending ${input.bankAccountLast4 || "0000"}` : "Credit profile";
    return {
      status: "VERIFIED" as const,
      summary: `${kind.toUpperCase()} demo check completed. This is simulated data, not an official verification.`,
      maskedSubject: subject,
      providerRef: `DEMO-${Date.now().toString(36).toUpperCase()}`,
      mode: "SIMULATED" as const
    };
  }
}
