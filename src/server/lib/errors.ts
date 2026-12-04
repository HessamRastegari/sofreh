export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what = 'Resource') => new AppError(404, 'not_found', `${what} not found`);
export const forbidden = (msg = 'You do not have permission to do this') => new AppError(403, 'forbidden', msg);
export const unauthorized = () => new AppError(401, 'unauthorized', 'Sign in required');
export const conflict = (msg: string, details?: unknown) => new AppError(409, 'conflict', msg, details);
export const badRequest = (msg: string, details?: unknown) => new AppError(400, 'bad_request', msg, details);
