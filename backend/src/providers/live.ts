import { VerificationInput, VerificationKind, VerificationProvider } from "./types";

/**
 * Generic fail-closed HTTP adapter. Provider-specific authentication, request body,
 * signing, and response mapping must be implemented from the provider's official docs.
 * This adapter must never be treated as a universal KYC integration.
 */
export class LiveProvider implements VerificationProvider {
  async verify(kind: VerificationKind, input: VerificationInput) {
    if (!input.consent) throw new Error("Explicit consent is required");
    const base = process.env.PROVIDER_BASE_URL;
    const key = process.env.PROVIDER_API_KEY;
    const path = process.env[`PROVIDER_${kind.toUpperCase()}_PATH`];
    if (!base || !key || !path) throw new Error(`Live ${kind} provider is not configured. Add approved sandbox credentials and endpoint mapping.`);
    const response = await fetch(new URL(path, base), {
      method: "POST",
      headers: { "content-type": "application/json", "authorization": `Bearer ${key}` },
      body: JSON.stringify({
        consent: true,
        applicationId: input.applicationId,
        // Only the minimum demo fields are forwarded. Adapt this payload to the approved provider contract.
        aadhaarLast4: input.aadhaarLast4,
        pan: input.pan,
        fullName: input.fullName,
        dateOfBirth: input.dateOfBirth,
        bankAccountLast4: input.bankAccountLast4,
        ifsc: input.ifsc
      }),
      signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new Error(`Provider returned HTTP ${response.status}`);
    const data = await response.json() as any;
    // Fail closed unless provider response mapping explicitly confirms success.
    if (data.status !== "VERIFIED" && data.status !== "FAILED") throw new Error("Unrecognized provider response; configure a provider-specific response mapper.");
    return {
      status: data.status,
      summary: String(data.summary || "Provider response received").slice(0, 500),
      maskedSubject: data.maskedSubject ? String(data.maskedSubject).slice(0, 80) : undefined,
      providerRef: data.referenceId ? String(data.referenceId).slice(0, 100) : undefined,
      mode: "SANDBOX" as const
    };
  }
}
