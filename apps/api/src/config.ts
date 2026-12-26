function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required environment variable: ${name}`);
  return v;
}

export const config = {
  port: Number(process.env.PORT ?? 4000),
  corsOrigins: (process.env.CORS_ORIGINS ?? "http://localhost:3000").split(",").map((s) => s.trim()),
  get jwtSecret(): string {
    const s = required("JWT_SECRET");
    if (s.length < 32) throw new Error("JWT_SECRET must be at least 32 characters");
    return s;
  },
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "7d",
};
