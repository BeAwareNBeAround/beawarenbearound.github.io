// Shared typed error class for diary backup parsing, validation, and encryption.
export class BackupError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'BackupError';
    this.code = code;
    Object.assign(this, extra);
  }
}
