import { ProviderResult, VerificationInput, VerificationKind, VerificationProvider } from "./types";

function formatDobForSandbox(dob: string): string {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob.trim());
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  return dob.trim();
}

/**
 * Sandbox.co.in fail-closed HTTP adapter.
 * Authenticates via POST /authenticate (x-api-key + x-api-secret) to obtain a short-lived
 * access_token, then calls the configured Sandbox.co.in verification endpoints.
 */
export class LiveProvider implements VerificationProvider {
  private cachedToken: string | null = null;
  private tokenExpiresAt = 0;

  private getConfig() {
    const base = process.env.PROVIDER_BASE_URL;
    const key = process.env.PROVIDER_API_KEY;
    const secret = process.env.PROVIDER_API_SECRET;
    if (!base || !key || !secret) {
      throw new Error("Live provider is not configured. Set PROVIDER_BASE_URL, PROVIDER_API_KEY, and PROVIDER_API_SECRET.");
    }
    return { base, key, secret };
  }

  private async getAccessToken(base: string, key: string, secret: string): Promise<string> {
    if (this.cachedToken && Date.now() < this.tokenExpiresAt) {
      return this.cachedToken;
    }
    const res = await fetch(new URL("/authenticate", base), {
      method: "POST",
      headers: {
        "x-api-key": key,
        "x-api-secret": secret,
        "x-api-version": "1.0",
        "content-type": "application/json",
      },
      signal: AbortSignal.timeout(12000),
    });
    const body = (await res.json().catch(() => ({}))) as any;
    if (!res.ok || !body?.data?.access_token) {
      throw new Error(`Provider authentication failed (HTTP ${res.status})${body?.message ? `: ${body.message}` : ""}`);
    }
    this.cachedToken = String(body.data.access_token);
    this.tokenExpiresAt = Date.now() + 12 * 60 * 60 * 1000;
    return this.cachedToken;
  }

  async verify(kind: VerificationKind, input: VerificationInput): Promise<ProviderResult> {
    if (!input.consent) throw new Error("Explicit consent is required");
    const { base, key, secret } = this.getConfig();

    if (kind === "aadhaar") {
      throw new Error("Aadhaar live verification requires a DigiLocker/UIDAI-approved OTP flow; demo mode only collects the last 4 digits.");
    }
    if (kind === "cibil") {
      throw new Error("Credit bureau (CIBIL) live verification is not offered by Sandbox.co.in and requires an authorized bureau partner.");
    }

    const token = await this.getAccessToken(base, key, secret);
    const headers: Record<string, string> = {
      authorization: token,
      "x-api-key": key,
      "x-api-version": "1.0",
      "content-type": "application/json",
    };

    if (kind === "pan") {
      if (!input.pan || !input.fullName || !input.dateOfBirth) {
        throw new Error("PAN, full name, and date of birth are required for live PAN verification.");
      }
      const path = process.env.PROVIDER_PAN_PATH || "/kyc/pan/verify";
      const res = await fetch(new URL(path, base), {
        method: "POST",
        headers,
        body: JSON.stringify({
          "@entity": "in.co.sandbox.kyc.pan_verification.request",
          pan: input.pan,
          name_as_per_pan: input.fullName,
          date_of_birth: formatDobForSandbox(input.dateOfBirth),
          consent: "Y",
          reason: "Customer onboarding and KYC verification",
        }),
        signal: AbortSignal.timeout(12000),
      });
      const json = (await res.json().catch(() => ({}))) as any;
      if (!res.ok) {
        throw new Error(`Provider returned HTTP ${res.status}${json?.message ? `: ${json.message}` : ""}`);
      }
      const data = json?.data;
      if (!data || typeof data.status !== "string") {
        throw new Error("Unrecognized PAN provider response.");
      }
      const verified = data.status.toLowerCase() === "valid";
      return {
        status: verified ? "VERIFIED" : "FAILED",
        summary: `${data.status_description || data.status} (name match: ${Boolean(data.name_as_per_pan_match)}, DOB match: ${Boolean(data.date_of_birth_match)})`.slice(0, 500),
        maskedSubject: `XXXXX${input.pan.slice(-5, -1)}X`,
        providerRef: json.transaction_id ? String(json.transaction_id).slice(0, 100) : undefined,
        mode: "SANDBOX",
      };
    }

    // kind === "bank"
    const accountNumber = input.bankAccountNumber || input.bankAccountLast4;
    if (!accountNumber || !input.ifsc) {
      throw new Error("Bank account number and IFSC code are required for live bank verification.");
    }
    const pathTemplate = process.env.PROVIDER_BANK_PATH || "/bank/:ifsc/accounts/:account_number/penniless-verify";
    const path = pathTemplate
      .replace(":ifsc", encodeURIComponent(input.ifsc))
      .replace(":account_number", encodeURIComponent(accountNumber));
    const res = await fetch(new URL(path, base), {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(12000),
    });
    const json = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      throw new Error(`Provider returned HTTP ${res.status}${json?.message ? `: ${json.message}` : ""}`);
    }
    const data = json?.data;
    if (!data || typeof data.account_exists !== "boolean") {
      throw new Error("Unrecognized bank provider response.");
    }
    return {
      status: data.account_exists ? "VERIFIED" : "FAILED",
      summary: data.account_exists
        ? `Bank account verified${data.name_at_bank ? ` (${String(data.name_at_bank).slice(0, 80)})` : ""}`
        : String(data.message || "Bank account could not be verified").slice(0, 500),
      maskedSubject: `Account ending ${accountNumber.slice(-4)}`,
      providerRef: json.transaction_id ? String(json.transaction_id).slice(0, 100) : undefined,
      mode: "SANDBOX",
    };
  }
}
