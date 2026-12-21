import { Schema, model, Types } from 'mongoose';

import { applyJsonShape } from '@/models/shared';

/**
 * Master admin: runs the CRM itself and sees every company.
 * Not a company user, so kept apart from User. Created only with
 * `npm run create:master-admin`; no API can create one.
 */
export interface PlatformAdminDoc {
  _id: Types.ObjectId;
  name: string;
  email: string;
  passwordHash: string;
  isActive: boolean;
  /** Raised on sign-out and password change: ends every older token. */
  tokenVersion: number;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const platformAdminSchema = new Schema<PlatformAdminDoc>(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    passwordHash: { type: String, required: true, select: false },
    isActive: { type: Boolean, default: true },
    tokenVersion: { type: Number, default: 0 },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true },
);

applyJsonShape(platformAdminSchema);

export const PlatformAdmin = model<PlatformAdminDoc>('PlatformAdmin', platformAdminSchema);
