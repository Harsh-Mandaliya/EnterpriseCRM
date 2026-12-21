import {
  NextFunction,
  Request,
  Response,
} from 'express';

import {
  AnyZodObject,
  ZodError,
} from 'zod';

import { ApiError } from '@/utils/apiError';

/** "companyName" → "Company name" */
function fieldLabel(field: string): string {
  const words = field.replace(/Id$/, '').replace(/([A-Z])/g, ' $1').toLowerCase().trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * The first problem as a sentence for the user, plus every message
 * grouped by the field it belongs to (forms show them in place).
 */
export function describeIssues(err: ZodError): [string, { formErrors: string[]; fieldErrors: Record<string, string[]> }] {
  const formErrors: string[] = [];
  const fieldErrors: Record<string, string[]> = {};

  for (const issue of err.issues) {
    // path = ['body', 'email'] | ['body', 'lineItems', 0, 'quantity'] | ['body']
    const [, field] = issue.path;
    if (field === undefined) formErrors.push(issue.message);
    else (fieldErrors[String(field)] ??= []).push(issue.message);
  }

  const [first] = err.issues;
  const field = first?.path.filter(p => typeof p === 'string').slice(1).pop();
  const message = !first
    ? 'Validation failed'
    : field === undefined
      ? first.message
      : first.message === 'Required'
        ? `${fieldLabel(String(field))} is required`
        : // "Company name is too short" already names its field.
          first.message.toLowerCase().startsWith(fieldLabel(String(field)).toLowerCase())
          ? first.message
          : `${fieldLabel(String(field))}: ${first.message}`;
  return [message, { formErrors, fieldErrors }];
}

/**
 * Validates request body, query and params
 * against a Zod schema.
 *
 * The schema should have this structure:
 *
 * {
 *   body: ...,
 *   query: ...,
 *   params: ...
 * }
 *
 * Parsed values are written back to the request.
 */
export function validate(
  schema: AnyZodObject,
) {
  return (
    req: Request,
    _res: Response,
    next: NextFunction,
  ) => {
    try {
      /* ------------------------------------------------------
         PARSE REQUEST
      ------------------------------------------------------ */

      const parsed = schema.parse({
        body: req.body,
        query: req.query,
        params: req.params,
      });

      /* ------------------------------------------------------
         REPLACE WITH VALIDATED VALUES
      ------------------------------------------------------ */

      if (parsed.body !== undefined) {
        req.body = parsed.body;
      }

      if (parsed.query !== undefined) {
        req.query = parsed.query;
      }

      if (parsed.params !== undefined) {
        req.params = parsed.params;
      }

      return next();
    } catch (err) {
      /* ------------------------------------------------------
         ZOD VALIDATION ERROR
      ------------------------------------------------------ */

      if (err instanceof ZodError) {
        return next(
          ApiError.badRequest(
            ...describeIssues(err),
          ),
        );
      }

      /* ------------------------------------------------------
         UNKNOWN ERROR
      ------------------------------------------------------ */

      return next(err);
    }
  };
}