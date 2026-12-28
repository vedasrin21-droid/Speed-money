export type VerificationKind = "aadhaar" | "pan" | "cibil" | "bank";
export type VerificationInput = {
  applicationId: string;
  consent: boolean;
  aadhaarLast4?: string;
  digilockerSessionId?: string;
  pan?: string;
  fullName?: string;
  dateOfBirth?: string;
  bankAccountLast4?: string;
  bankAccountNumber?: string;
  ifsc?: string;
};
export type ProviderResult = {
  status: "VERIFIED" | "FAILED";
  summary: string;
  maskedSubject?: string;
  providerRef?: string;
  mode: "SIMULATED" | "SANDBOX";
};
export interface VerificationProvider {
  verify(kind: VerificationKind, input: VerificationInput): Promise<ProviderResult>;
}
