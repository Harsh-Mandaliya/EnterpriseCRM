import { Schema, model, Types } from 'mongoose';
import { applyJsonShape } from '@/models/shared';

/* ============================================================
   v1.6 — attendance, leave, quotations / sales orders, targets
============================================================ */

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;

/** One row per user per calendar day (the company's local date). */
export interface AttendanceDoc {
  _id: Types.ObjectId;
  companyId: Types.ObjectId;
  userId: Types.ObjectId;
  /** YYYY-MM-DD in the company's time zone. */
  date: string;
  status: 'PRESENT' | 'HALF_DAY' | 'LEAVE';
  checkInAt: Date | null;
  checkOutAt: Date | null;
  note: string | null;
}

const attendanceSchema = new Schema<AttendanceDoc>(
  {
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    date: { type: String, required: true, match: DAY },
    status: { type: String, enum: ['PRESENT', 'HALF_DAY', 'LEAVE'], default: 'PRESENT' },
    checkInAt: { type: Date, default: null },
    checkOutAt: { type: Date, default: null },
    note: { type: String, trim: true, maxlength: 200, default: null },
  },
  { timestamps: true },
);
// The unique index is what stops a double check-in.
attendanceSchema.index({ companyId: 1, userId: 1, date: 1 }, { unique: true });
attendanceSchema.index({ companyId: 1, date: 1 });
applyJsonShape(attendanceSchema);
export const Attendance = model<AttendanceDoc>('Attendance', attendanceSchema);

/** Leave asked by a user; approved or rejected by someone above them. */
export interface LeaveRequestDoc {
  _id: Types.ObjectId;
  companyId: Types.ObjectId;
  userId: Types.ObjectId;
  fromDate: string;
  toDate: string;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  decidedById: Types.ObjectId | null;
  decidedAt: Date | null;
  decisionNote: string | null;
  createdAt: Date;
}

const leaveSchema = new Schema<LeaveRequestDoc>(
  {
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    fromDate: { type: String, required: true, match: DAY },
    toDate: { type: String, required: true, match: DAY },
    reason: { type: String, required: true, trim: true, maxlength: 300 },
    status: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED'], default: 'PENDING' },
    decidedById: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    decidedAt: { type: Date, default: null },
    decisionNote: { type: String, trim: true, maxlength: 200, default: null },
  },
  { timestamps: true },
);
leaveSchema.index({ companyId: 1, userId: 1, createdAt: -1 });
leaveSchema.index({ companyId: 1, status: 1 });
applyJsonShape(leaveSchema);
export const LeaveRequest = model<LeaveRequestDoc>('LeaveRequest', leaveSchema);

/**
 * A quotation. Once the customer accepts it, it is the sales order
 * (it gets an order number); a sales order can be turned into an invoice.
 */
export interface QuotationDoc {
  _id: Types.ObjectId;
  companyId: Types.ObjectId;
  number: string;
  /** Set when accepted: the same document is now the sales order. */
  orderNumber: string | null;
  customerId: Types.ObjectId;
  opportunityId: Types.ObjectId | null;
  lineItems: { productId?: Types.ObjectId | null; description: string; quantity: number; unitPrice: number }[];
  taxRate: number;
  subtotal: number;
  tax: number;
  total: number;
  validUntil: Date;
  notes: string | null;
  status: 'DRAFT' | 'SENT' | 'ACCEPTED' | 'REJECTED' | 'INVOICED';
  createdById: Types.ObjectId;
  acceptedAt: Date | null;
  invoiceId: Types.ObjectId | null;
  createdAt: Date;
}

const quotationSchema = new Schema<QuotationDoc>(
  {
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', required: true },
    number: { type: String, required: true },
    orderNumber: { type: String, default: null },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
    opportunityId: { type: Schema.Types.ObjectId, ref: 'Opportunity', default: null },
    lineItems: [
      {
        _id: false,
        productId: { type: Schema.Types.ObjectId, ref: 'Product', default: null },
        description: { type: String, required: true, trim: true },
        quantity: { type: Number, required: true, min: 0.01 },
        unitPrice: { type: Number, required: true, min: 0 },
      },
    ],
    taxRate: { type: Number, default: 0, min: 0, max: 100 },
    subtotal: { type: Number, required: true },
    tax: { type: Number, required: true },
    total: { type: Number, required: true },
    validUntil: { type: Date, required: true },
    notes: { type: String, trim: true, maxlength: 1000, default: null },
    status: { type: String, enum: ['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'INVOICED'], default: 'DRAFT' },
    createdById: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    acceptedAt: { type: Date, default: null },
    invoiceId: { type: Schema.Types.ObjectId, ref: 'Invoice', default: null },
  },
  { timestamps: true },
);
quotationSchema.index({ companyId: 1, number: 1 }, { unique: true });
// Only accepted quotations have an order number.
quotationSchema.index({ companyId: 1, orderNumber: 1 }, { unique: true, partialFilterExpression: { orderNumber: { $type: 'string' } } });
quotationSchema.index({ companyId: 1, createdById: 1, createdAt: -1 });
applyJsonShape(quotationSchema);
export const Quotation = model<QuotationDoc>('Quotation', quotationSchema);

/** Monthly sales target for one person. */
export interface SalesTargetDoc {
  _id: Types.ObjectId;
  companyId: Types.ObjectId;
  userId: Types.ObjectId;
  /** YYYY-MM */
  month: string;
  amount: number;
  setById: Types.ObjectId;
}

const targetSchema = new Schema<SalesTargetDoc>(
  {
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    month: { type: String, required: true, match: MONTH },
    amount: { type: Number, required: true, min: 0 },
    setById: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);
targetSchema.index({ companyId: 1, userId: 1, month: 1 }, { unique: true });
applyJsonShape(targetSchema);
export const SalesTarget = model<SalesTargetDoc>('SalesTarget', targetSchema);
