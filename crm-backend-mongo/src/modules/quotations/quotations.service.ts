import { Quotation } from '@/models';
import { computeTotals, createInvoice } from '@/modules/invoices/invoices.service';
import { ApiError } from '@/utils/apiError';
import { assertSameCompanyRefs, withScope } from '@/utils/scope';

type Scope = Record<string, unknown>;
type LineItem = { productId?: string; description: string; quantity: number; unitPrice: number };

const POPULATE = [
  { path: 'customerId', select: 'name email phone gstin address' },
  { path: 'createdById', select: 'name role' },
];

/** A sent quotation past its validity date reads as EXPIRED (no cron job needed). */
function shape(doc: any) {
  const json = doc.toJSON();
  if (json.customerId && typeof json.customerId === 'object') {
    json.customer = json.customerId;
    json.customerId = json.customerId.id;
  }
  if (json.createdById && typeof json.createdById === 'object') {
    json.createdBy = { id: json.createdById.id, name: json.createdById.name, role: json.createdById.role };
    json.createdById = json.createdById.id;
  }
  if ((json.status === 'DRAFT' || json.status === 'SENT') && new Date(json.validUntil) < new Date()) json.expired = true;
  return json;
}

/** Highest existing number + 1, compared as a number (see invoices.service). */
async function nextNumber(companyId: string, field: 'number' | 'orderNumber', prefix: string) {
  const latest = await Quotation.findOne({ companyId, [field]: new RegExp(`^${prefix}-\\d+$`) })
    .sort({ [field]: -1 })
    .collation({ locale: 'en', numericOrdering: true })
    .select(field)
    .lean();
  const last = latest ? Number(String(latest[field]).slice(prefix.length + 1)) : 0;
  return `${prefix}-${String(last + 1).padStart(4, '0')}`;
}

/** Runs `write` with a fresh number, retrying when two saves pick the same one. */
async function withNumber<T>(write: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await write();
    } catch (err) {
      if ((err as { code?: number }).code !== 11000 || attempt >= 3) throw err;
    }
  }
}

export async function list(companyId: string, params: { status?: string; customerId?: string; orders?: boolean }, scope: Scope) {
  const filter: Record<string, unknown> = { companyId };
  if (params.customerId) filter.customerId = params.customerId;
  if (params.status) filter.status = params.status;
  // Sales orders = accepted quotations (whether or not invoiced yet).
  if (params.orders) filter.orderNumber = { $type: 'string' };
  const rows = await Quotation.find(withScope(filter, scope)).populate(POPULATE).sort({ createdAt: -1 }).limit(300);
  return rows.map(shape);
}

async function find(companyId: string, id: string, scope: Scope) {
  const doc = await Quotation.findOne(withScope({ _id: id, companyId }, scope)).populate(POPULATE);
  if (!doc) throw ApiError.notFound('Quotation not found');
  return doc;
}

export async function getOne(companyId: string, id: string, scope: Scope) {
  return shape(await find(companyId, id, scope));
}

export async function create(
  companyId: string,
  createdById: string,
  input: { customerId: string; opportunityId?: string; lineItems: LineItem[]; taxRate?: number; validUntil: string; notes?: string },
) {
  await assertSameCompanyRefs(companyId, { customerId: input.customerId, opportunityId: input.opportunityId });
  const totals = computeTotals(input.lineItems, input.taxRate ?? 0);
  const doc = await withNumber(async () =>
    Quotation.create({
      companyId,
      createdById,
      number: await nextNumber(companyId, 'number', 'QT'),
      customerId: input.customerId,
      opportunityId: input.opportunityId ?? null,
      lineItems: input.lineItems,
      taxRate: input.taxRate ?? 0,
      validUntil: new Date(input.validUntil),
      notes: input.notes ?? null,
      ...totals,
    }),
  );
  await doc.populate(POPULATE);
  return shape(doc);
}

/** Only while it is still a quotation: an accepted order's figures are fixed. */
export async function update(
  companyId: string,
  id: string,
  input: Partial<{ customerId: string; lineItems: LineItem[]; taxRate: number; validUntil: string; notes: string }>,
  scope: Scope,
) {
  const doc = await find(companyId, id, scope);
  if (doc.status !== 'DRAFT' && doc.status !== 'SENT') throw ApiError.conflict('An accepted or rejected quotation cannot be changed');
  await assertSameCompanyRefs(companyId, { customerId: input.customerId });

  if (input.customerId) doc.set('customerId', input.customerId);
  if (input.lineItems) doc.set('lineItems', input.lineItems);
  if (input.taxRate !== undefined) doc.taxRate = input.taxRate;
  if (input.validUntil) doc.validUntil = new Date(input.validUntil);
  if (input.notes !== undefined) doc.notes = input.notes || null;
  Object.assign(doc, computeTotals(doc.lineItems, doc.taxRate));
  await doc.save();
  await doc.populate(POPULATE);
  return shape(doc);
}

const NEXT: Record<string, string[]> = {
  DRAFT: ['SENT', 'ACCEPTED', 'REJECTED'],
  SENT: ['ACCEPTED', 'REJECTED'],
  REJECTED: [],
  ACCEPTED: [],
  INVOICED: [],
};

/** DRAFT → SENT → ACCEPTED (becomes a sales order) or REJECTED. */
export async function setStatus(companyId: string, id: string, status: 'SENT' | 'ACCEPTED' | 'REJECTED', scope: Scope) {
  const doc = await find(companyId, id, scope);
  if (!NEXT[doc.status].includes(status)) throw ApiError.conflict(`A ${doc.status.toLowerCase()} quotation cannot be marked ${status.toLowerCase()}`);

  doc.status = status;
  if (status === 'ACCEPTED') {
    doc.acceptedAt = new Date();
    await withNumber(async () => {
      doc.orderNumber = await nextNumber(companyId, 'orderNumber', 'SO');
      await doc.save();
    });
  } else {
    await doc.save();
  }
  await doc.populate(POPULATE);
  return shape(doc);
}

/** Sales order → invoice (once). The invoice copies the order's items and tax. */
export async function toInvoice(companyId: string, userId: string, id: string, scope: Scope) {
  const doc = await find(companyId, id, scope);
  if (doc.status === 'INVOICED') throw ApiError.conflict('This order has already been invoiced');
  if (doc.status !== 'ACCEPTED') throw ApiError.conflict('Only an accepted quotation (sales order) can be invoiced');

  const invoice = await createInvoice(companyId, userId, {
    customerId: doc.customerId._id?.toString() ?? String(doc.customerId),
    lineItems: doc.lineItems.map(li => ({ productId: li.productId?.toString(), description: li.description, quantity: li.quantity, unitPrice: li.unitPrice })),
    taxRate: doc.taxRate,
    dueDate: new Date(Date.now() + 15 * 86_400_000).toISOString(),
    notes: `Against sales order ${doc.orderNumber} (quotation ${doc.number}).`,
  });

  doc.status = 'INVOICED';
  doc.set('invoiceId', invoice.id);
  await doc.save();
  await doc.populate(POPULATE);
  return { quotation: shape(doc), invoice };
}

export async function remove(companyId: string, id: string, scope: Scope) {
  const doc = await find(companyId, id, scope);
  if (doc.status !== 'DRAFT') throw ApiError.conflict('Only a draft quotation can be deleted');
  await doc.deleteOne();
}
