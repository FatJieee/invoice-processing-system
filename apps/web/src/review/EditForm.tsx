import type { InvoiceEdit, PurchaseOrderDetail, SupplierOption } from '@ips/shared';

type Line = InvoiceEdit['lines'][number];
type Props = {
  value: InvoiceEdit;
  onChange(value: InvoiceEdit): void;
  /** The field the server could not read, such as `lines.0.unitPrice`. */
  invalid: string | null;
  suppliers: SupplierOption[];
  poLines: PurchaseOrderDetail['lines'];
};

const BLANK: Line = { itemCode: '', description: '', quantity: '', unitPrice: '', lineTotal: '', poLineId: null };

const FIELDS = [
  ['supplierName', 'Supplier name'],
  ['invoiceNumber', 'Invoice number'],
  ['poNumber', 'PO number'],
  ['invoiceDate', 'Invoice date (dd/mm/yyyy)'],
  ['dueDate', 'Due date (dd/mm/yyyy)'],
  ['currency', 'Currency'],
  ['taxAmount', 'Tax'],
  ['totalAmount', 'Total'],
] as const;

const COLUMNS = [
  ['itemCode', 'Code'],
  ['description', 'Description'],
  ['quantity', 'Quantity'],
  ['unitPrice', 'Unit price'],
  ['lineTotal', 'Amount'],
] as const;

export function EditForm({ value, onChange, invalid, suppliers, poLines }: Props) {
  const set = (change: Partial<InvoiceEdit>) => onChange({ ...value, ...change });
  const setLine = (index: number, change: Partial<Line>) =>
    set({ lines: value.lines.map((line, i) => (i === index ? { ...line, ...change } : line)) });
  const mark = (field: string) => (invalid === field ? { 'aria-invalid': true } : {});

  return (
    <>
      <div className="fields">
        <label>Supplier
          <select
            {...mark('supplierId')}
            value={value.supplierId ?? ''}
            onChange={(e) => set({ supplierId: e.target.value ? Number(e.target.value) : null })}
          >
            <option value="">Match the printed name</option>
            {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
          </select>
        </label>
        {FIELDS.map(([name, label]) => (
          <label key={name}>{label}
            <input
              {...mark(name)}
              value={value[name] ?? ''}
              onChange={(e) =>
                set({
                  [name]: e.target.value,
                  // A line picked on one purchase order means nothing on another.
                  ...(name === 'poNumber' && { lines: value.lines.map((line) => ({ ...line, poLineId: null })) }),
                })
              }
            />
          </label>
        ))}
        <label>Bank accounts (comma separated)
          <input
            value={value.bankAccounts.join(',')}
            onChange={(e) => set({ bankAccounts: e.target.value.split(',') })}
          />
        </label>
      </div>

      <h2>Lines</h2>
      {value.lines.map((line, index) => (
        <fieldset key={index}>
          <legend>Line {index + 1}</legend>
          {COLUMNS.map(([name, label]) => (
            <label key={name}>{label}
              <input
                {...mark(`lines.${index}.${name}`)}
                value={line[name] ?? ''}
                onChange={(e) => setLine(index, { [name]: e.target.value })}
              />
            </label>
          ))}
          <label>PO line
            <select
              {...mark(`lines.${index}.poLineId`)}
              value={line.poLineId ?? ''}
              onChange={(e) => setLine(index, { poLineId: e.target.value ? Number(e.target.value) : null })}
            >
              <option value="">Match automatically</option>
              {poLines.map((poLine) => (
                <option key={poLine.id} value={poLine.id}>{poLine.lineNo}. {poLine.itemCode} {poLine.description}</option>
              ))}
            </select>
          </label>
          <button type="button" onClick={() => set({ lines: value.lines.filter((_, i) => i !== index) })}>
            Remove line
          </button>
        </fieldset>
      ))}
      <button type="button" onClick={() => set({ lines: [...value.lines, BLANK] })}>Add line</button>
    </>
  );
}
