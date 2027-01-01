export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message, details) =>
  new ApiError(400, 'bad_request', message, details);

export const notFound = (what) =>
  new ApiError(404, 'not_found', `${what} not found`);

export const unauthorized = (message = 'Missing or invalid API key') =>
  new ApiError(401, 'unauthorized', message);

export const conflict = (message) => new ApiError(409, 'conflict', message);
