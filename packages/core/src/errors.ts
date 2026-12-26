export class AppError extends Error {
  constructor(public code: string, message: string, public status = 400, public details?: unknown) {
    super(message);
    this.name = "AppError";
  }
  toJSON() { return { error: this.code, message: this.message, ...(this.details !== undefined ? { details: this.details } : {}) }; }
}
