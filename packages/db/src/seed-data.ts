export const SEED_SUPPLIERS = [
  {
    code: 'S001',
    name: 'Acme Office Supplies Sdn Bhd',
    aliases: ['Acme Office Supplies'],
    accounts: ['5123 4567 8901'],
    purchaseOrders: [
      {
        poNumber: 'PO-2026-0001',
        subtotalSen: 305_000,
        lines: [
          { itemCode: 'PAP-A4', description: 'A4 Paper 80gsm (Ream)', quantityMilli: 100_000, unitPriceSen: 1250 },
          { itemCode: 'TON-BK', description: 'Black Toner Cartridge', quantityMilli: 10_000, unitPriceSen: 18_000 },
        ],
        // Received in full, so a clean invoice stays clean.
        receipts: [
          {
            receiptNo: 'GR-2026-0001',
            receivedDate: '2026-04-01',
            lines: [{ itemCode: 'PAP-A4', quantityMilli: 100_000 }, { itemCode: 'TON-BK', quantityMilli: 10_000 }],
          },
        ],
      },
    ],
  },
  {
    code: 'S002',
    name: 'Bright Tech Trading',
    aliases: ['Bright Tech'],
    accounts: ['8800 1122 3344'],
    purchaseOrders: [
      {
        poNumber: 'PO-2026-0002',
        subtotalSen: 260_000,
        lines: [{ itemCode: 'MON-24', description: '24-inch Monitor', quantityMilli: 5000, unitPriceSen: 52_000 }],
        // Three of the five have arrived.
        receipts: [
          { receiptNo: 'GR-2026-0002', receivedDate: '2026-04-01', lines: [{ itemCode: 'MON-24', quantityMilli: 3000 }] },
        ],
      },
    ],
  },
  {
    code: 'S003',
    name: 'Cahaya Cleaning Services',
    aliases: [],
    accounts: ['7000 5566 7788'],
    purchaseOrders: [
      {
        poNumber: 'PO-2026-0003',
        subtotalSen: 90_000,
        lines: [{ itemCode: 'CLN-M', description: 'Monthly Cleaning Service', quantityMilli: 3000, unitPriceSen: 30_000 }],
        // Nothing recorded yet.
        receipts: [],
      },
    ],
  },
];
