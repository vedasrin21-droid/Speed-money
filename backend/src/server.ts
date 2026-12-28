import "dotenv/config";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import express from "express";
import "express-async-errors";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "./db";
import { requireAuth, requireAdmin, signToken } from "./auth";
import { provider } from "./providers";
import { LiveProvider } from "./providers/live";
import { VerificationKind } from "./providers/types";

const app = express();
app.set("trust proxy", 1);
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        "font-src": ["'self'", "https://fonts.gstatic.com"],
      },
    },
  })
);
const allowedOrigins = (process.env.FRONTEND_ORIGIN || "http://localhost:5173")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
app.use(cors({ origin: allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins }));
app.use(express.json({ limit: "32kb" }));
app.use("/api", rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: true, legacyHeaders: false }));
app.get("/api/health", (_req, res) => res.json({ ok: true, service: "speedmoney-api", mode: process.env.VERIFICATION_MODE || "mock" }));

const loginSchema = z.object({ email: z.string().email(), password: z.string().min(8).max(128) });
app.post("/api/auth/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid login details" });
  const user = await prisma.user.findUnique({ where: { email: parsed.data.email.toLowerCase() } });
  if (!user || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) return res.status(401).json({ error: "Email or password is incorrect" });
  const token = signToken({ id: user.id, email: user.email, role: user.role });
  res.json({ token, user: { id: user.id, email: user.email, role: user.role } });
});

app.post("/api/auth/register", async (req, res) => {
  const parsed = z.object({ email: z.string().email(), password: z.string().min(10).max(128) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Use a valid email and a password with at least 10 characters" });
  const email = parsed.data.email.toLowerCase();
  if (await prisma.user.findUnique({ where: { email } })) return res.status(409).json({ error: "An account with this email already exists" });
  const user = await prisma.user.create({ data: { email, passwordHash: await bcrypt.hash(parsed.data.password, 12), role: "CUSTOMER" } });
  const token = signToken({ id: user.id, email: user.email, role: user.role });
  res.status(201).json({ token, user: { id: user.id, email: user.email, role: user.role } });
});

app.get("/api/auth/me", requireAuth, (req, res) => res.json({ user: req.user }));

app.post("/api/applications/guest", async (_req, res) => {
  const suffix = crypto.randomBytes(8).toString("hex");
  const email = `guest_${suffix}@guest.speedmoney.local`;
  const passwordHash = await bcrypt.hash(crypto.randomBytes(24).toString("hex"), 10);
  const user = await prisma.user.create({ data: { email, passwordHash, role: "CUSTOMER" } });
  const application = await prisma.application.create({ data: { userId: user.id } });
  const token = signToken({ id: user.id, email: user.email, role: user.role });
  res.status(201).json({ ...application, token });
});
app.post("/api/applications", requireAuth, async (req, res) => {
  const application = await prisma.application.create({ data: { userId: req.user!.id } });
  res.status(201).json(application);
});
app.get("/api/applications/me", requireAuth, async (req, res) => {
  const rows = await prisma.application.findMany({ where: { userId: req.user!.id }, include: { verifications: true }, orderBy: { createdAt: "desc" } });
  res.json(rows);
});

app.post("/api/verifications/aadhaar/digilocker/init", requireAuth, async (req, res) => {
  const parsed = z.object({
    applicationId: z.string().min(1),
    consent: z.literal(true),
    redirectUrl: z.string().url()
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Valid applicationId, consent, and redirectUrl are required" });
  const application = await prisma.application.findFirst({ where: { id: parsed.data.applicationId, userId: req.user!.id } });
  if (!application) return res.status(404).json({ error: "Application not found" });
  if (!(provider instanceof LiveProvider)) {
    return res.json({ simulated: true, mode: "SIMULATED" });
  }
  try {
    const session = await provider.initDigilockerSession(parsed.data.redirectUrl);
    res.json({ ...session, mode: "SANDBOX" });
  } catch (e) {
    res.status(502).json({ error: e instanceof Error ? e.message : "DigiLocker initialization failed" });
  }
});

const kindMap: Record<string, VerificationKind> = { aadhaar: "aadhaar", pan: "pan", cibil: "cibil", bank: "bank" };
app.post("/api/verifications/:type", requireAuth, async (req, res) => {
  const rawType = Array.isArray(req.params.type) ? req.params.type[0] : req.params.type;
  const kind = kindMap[rawType];
  if (!kind) return res.status(404).json({ error: "Unknown verification type" });
  const schema = z.object({
    applicationId: z.string().min(1), consent: z.literal(true),
    aadhaarLast4: z.string().regex(/^\d{4}$/).optional(),
    digilockerSessionId: z.string().min(1).max(120).optional(),
    pan: z.string().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/).optional(),
    fullName: z.string().min(2).max(100).optional(),
    dateOfBirth: z.string().optional(),
    bankAccountLast4: z.string().regex(/^\d{4}$/).optional(),
    bankAccountNumber: z.string().regex(/^\d{6,20}$/).optional(),
    ifsc: z.string().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/).optional()
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Please check the submitted fields and consent" });
  const application = await prisma.application.findFirst({ where: { id: parsed.data.applicationId, userId: req.user!.id } });
  if (!application) return res.status(404).json({ error: "Application not found" });
  try {
    const result = await provider.verify(kind, parsed.data);
    const record = await prisma.verification.create({
      data: { applicationId: application.id, type: kind.toUpperCase() as any, status: result.status,
        mode: result.mode, maskedSubject: result.maskedSubject, resultSummary: result.summary, providerRef: result.providerRef }
    });
    res.json({ ...record, simulated: result.mode === "SIMULATED" });
  } catch (e) {
    res.status(502).json({ error: e instanceof Error ? e.message : "Verification provider error" });
  }
});

app.get("/api/admin/overview", requireAuth, requireAdmin, async (_req, res) => {
  const [applications, verified, pending, failed] = await Promise.all([
    prisma.application.count(),
    prisma.verification.count({ where: { status: "VERIFIED" } }),
    prisma.verification.count({ where: { status: "PENDING" } }),
    prisma.verification.count({ where: { status: "FAILED" } })
  ]);
  res.json({ applications, verified, pending, failed });
});
app.get("/api/admin/applications", requireAuth, requireAdmin, async (_req, res) => {
  const rows = await prisma.application.findMany({
    include: { user: { select: { email: true } }, verifications: { orderBy: { createdAt: "desc" } } },
    orderBy: { createdAt: "desc" }, take: 100
  });
  res.json(rows);
});

async function bootstrap() {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) throw new Error("JWT_SECRET must contain at least 32 characters");
  const email = (process.env.ADMIN_EMAIL || "admin@speedmoney.local").toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!password || password.length < 12) throw new Error("Set ADMIN_PASSWORD to at least 12 characters");
  const exists = await prisma.user.findUnique({ where: { email } });
  if (!exists) await prisma.user.create({ data: { email, passwordHash: await bcrypt.hash(password, 12), role: "ADMIN" } });
  const port = Number(process.env.PORT || 4000);
  const frontendDist = path.resolve(__dirname, "../../frontend/dist");
  if (process.env.SERVE_FRONTEND !== "false" && fs.existsSync(frontendDist)) {
    app.use(express.static(frontendDist));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api")) return next();
      res.sendFile(path.join(frontendDist, "index.html"));
    });
  }
  app.use((err: Error & { status?: number }, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) return next(err);
    console.error(err);
    const status = err.status ?? 500;
    res.status(status).json({ error: status < 500 ? "Invalid request" : "Something went wrong" });
  });
  app.listen(port, "0.0.0.0", () => console.log(`SpeedMoney API listening on 0.0.0.0:${port}`));
}
bootstrap().catch(err => { console.error(err); process.exit(1); });
