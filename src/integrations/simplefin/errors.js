// The error SimpleFIN problems are reported with.

class SimpleFINError extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
}

export { SimpleFINError };
