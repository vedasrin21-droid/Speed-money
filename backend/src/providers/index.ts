import { MockProvider } from "./mock";
import { LiveProvider } from "./live";
export const provider = process.env.VERIFICATION_MODE === "live" ? new LiveProvider() : new MockProvider();
