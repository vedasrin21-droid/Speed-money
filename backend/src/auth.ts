import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { prisma } from "./db";
export type AuthUser = { id: string; role: "CUSTOMER" | "ADMIN"; email: string };
declare global { namespace Express { interface Request { user?: AuthUser } } }
export function signToken(user: AuthUser) {
  return jwt.sign(user, process.env.JWT_SECRET!, { expiresIn: (process.env.JWT_EXPIRES_IN || "8h") as jwt.SignOptions["expiresIn"] });
}
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) return res.status(401).json({ error: "Authentication required" });
    req.user = jwt.verify(header.slice(7), process.env.JWT_SECRET!) as AuthUser;
    next();
  } catch { return res.status(401).json({ error: "Invalid or expired session" }); }
}
export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (req.user?.role !== "ADMIN") return res.status(403).json({ error: "Administrator access required" });
  next();
}
