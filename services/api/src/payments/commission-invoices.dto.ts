import { ApiProperty } from '@nestjs/swagger';

export class CommissionInvoiceLine {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid', description: 'The seller’s course order the commission was taken on.' })
  sellerOrderId!: string;

  @ApiProperty({ description: 'The seller’s own tax invoice for the course, to find the sale by.' })
  sellerInvoiceNumber!: string;

  @ApiProperty({ format: 'date' })
  soldOn!: string;

  @ApiProperty()
  commissionPaise!: number;

  @ApiProperty()
  taxPaise!: number;
}

export class CommissionCreditNote {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid', description: 'The invoice line - one sale - it reverses.' })
  lineId!: string;

  @ApiProperty({ example: 'PCN/2627/00001' })
  number!: string;

  @ApiProperty({ format: 'date' })
  issuedOn!: string;

  @ApiProperty()
  reason!: string;

  @ApiProperty()
  commissionPaise!: number;

  @ApiProperty()
  taxPaise!: number;

  @ApiProperty()
  cgstPaise!: number;

  @ApiProperty()
  sgstPaise!: number;

  @ApiProperty()
  igstPaise!: number;

  @ApiProperty()
  totalPaise!: number;
}

/**
 * The platform's tax invoice to a seller for its commission on network sales
 * (S2-PAY-15, ADR-0015). Data, not a page: the printed document waits for the
 * render service, as every other invoice's PDF does.
 */
export class CommissionInvoice {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: ['tax_invoice'] })
  kind!: 'tax_invoice';

  @ApiProperty({ example: 'PC/2627/00001', description: 'From the platform’s own series.' })
  number!: string;

  @ApiProperty({ format: 'date' })
  issuedOn!: string;

  @ApiProperty({
    enum: ['per_sale', 'monthly'],
    description: 'One sale per invoice today; monthly if the CA asks for it (owner question A15).',
  })
  cadence!: 'per_sale' | 'monthly';

  @ApiProperty({ format: 'uuid' })
  sellerTenantId!: string;

  @ApiProperty()
  sellerName!: string;

  @ApiProperty({ description: 'The supplier: Realtime Schools.' })
  platformGstin!: string;

  @ApiProperty({ description: 'The recipient: the seller, who takes the input tax credit.' })
  sellerGstin!: string;

  @ApiProperty({ description: 'Two-digit GST state code: the seller’s state (IGST Act s.12(2)(a)).' })
  placeOfSupply!: string;

  @ApiProperty({ example: '998599', description: 'The SAC the platform invoices under; the CA confirms it.' })
  sac!: string;

  @ApiProperty()
  gstRateBp!: number;

  @ApiProperty()
  commissionPaise!: number;

  @ApiProperty()
  taxPaise!: number;

  @ApiProperty({ description: 'Inside the platform’s own state: half the tax, rounded down.' })
  cgstPaise!: number;

  @ApiProperty({ description: 'Inside the platform’s own state: the other half, with any odd paisa.' })
  sgstPaise!: number;

  @ApiProperty({ description: 'Across a state border: all the tax.' })
  igstPaise!: number;

  @ApiProperty()
  totalPaise!: number;

  @ApiProperty({ type: [CommissionInvoiceLine] })
  lines!: CommissionInvoiceLine[];

  @ApiProperty({ type: [CommissionCreditNote], description: 'One for each sale on it that was refunded.' })
  creditNotes!: CommissionCreditNote[];
}

export class CommissionInvoiceSweep {
  @ApiProperty({ description: 'Network sales looked at.' })
  checked!: number;

  @ApiProperty({ description: 'Invoices issued by this sweep.' })
  issued!: number;

  @ApiProperty({ description: 'Credit notes issued by this sweep.' })
  credited!: number;

  @ApiProperty({
    description:
      'Sales whose commission could not be invoiced, and why: seller_gstin (the seller has no ' +
      'GSTIN) or platform_gstin (the platform has none recorded).',
    type: 'array',
    items: {
      type: 'object',
      properties: {
        sellerTenantId: { type: 'string', format: 'uuid' },
        orderId: { type: 'string', format: 'uuid' },
        reason: { type: 'string' },
      },
    },
  })
  held!: { sellerTenantId: string; orderId: string; reason: string }[];
}
