import { z } from 'zod';
import { VERIFICATION_METHODS } from './credential-config';

const uuid = z.string().uuid();

/** Shape only: what makes a name or a review period acceptable is the application's to say. */
export const createCredentialTypeSchema = z.object({
  name: z.string().trim().min(1).max(200),
  issuer: z.string().trim().min(1).max(200),
  expires: z.boolean().default(true),
  reviewDays: z.coerce.number().int(),
  verificationMethod: z.enum(VERIFICATION_METHODS),
});

export const updateCredentialTypeSchema = z.object({
  id: uuid,
  name: z.string().trim().min(1).max(200),
  issuer: z.string().trim().min(1).max(200),
  expires: z.boolean(),
  reviewDays: z.coerce.number().int(),
});

export const setCredentialRequirementSchema = z.object({
  professionalCategoryId: uuid,
  credentialTypeId: uuid,
  isMandatory: z.boolean(),
});

export const requirementIdSchema = z.object({ id: uuid });
