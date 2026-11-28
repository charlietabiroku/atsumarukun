export class DataAccessError extends Error {
  constructor() { super("Temporarily unable to access event data. Please try again."); }
}

export function checkLookupError(error: { code?: string } | null) {
  if (error && error.code !== "PGRST116") throw new DataAccessError();
}
