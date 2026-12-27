import { HttpError } from './auth.js';

/** Validates req[source] against a zod schema and replaces it with parsed output. */
export function validate(schema, source = 'body') {
  return (req, _res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      return next(
        new HttpError(400, 'Validation failed.', 'VALIDATION_ERROR', {
          issues: result.error.issues.map((i) => ({
            path: i.path.join('.'),
            message: i.message,
          })),
        })
      );
    }
    req[source] = result.data;
    return next();
  };
}
