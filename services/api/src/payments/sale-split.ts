/**
 * The arithmetic of one sale, in whole paise.
 *
 * Kept as a pure function so that the rule is stated once and tested on its
 * own against awkward numbers, and so that the order, the invoice and the
 * split cannot each round in their own way.
 *
 * Two roundings happen, and each has exactly one rule.
 *
 * **Tax rounds half up, on the whole supply.** GST is computed on the taxable
 * value of the invoice - unit price times seats - rather than per seat and
 * summed, because the invoice shows one line and one tax figure and those must
 * agree with each other. Half a paisa rounds up, which is the convention a
 * return is filed in.
 *
 * **The creator's share is floored, and the school takes the remainder.** A
 * share in basis points does not divide every price, and somebody has to take
 * the leftover paisa, forever, consistently. It is the school: it is the
 * supplier on the invoice and the party the money settles to (ADR-0009). So
 * `creatorPaise + schoolPaise === pricePaise`, always, and 0043 checks the
 * same equation in the database.
 *
 * The share is of the taxable value, never of the tax. GST is the school's to
 * remit, and a creator paid a share of it would be paid the exchequer's money.
 */
export interface SaleTerms {
  readonly unitPricePaise: number;
  readonly seats: number;
  readonly gstRateBp: number;
  readonly creatorShareBp: number;
}

export interface SaleAmounts {
  readonly pricePaise: number;
  readonly taxPaise: number;
  readonly totalPaise: number;
  readonly creatorPaise: number;
  readonly schoolPaise: number;
}

/** Basis points in one. 10000 bp is 100%. */
const WHOLE = 10_000n;

export function saleAmounts(terms: SaleTerms): SaleAmounts {
  for (const [name, value] of Object.entries(terms)) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new RangeError(`${name} must be a non-negative whole number, not ${value}`);
    }
  }
  if (terms.unitPricePaise < 1 || terms.seats < 1) {
    throw new RangeError('A sale needs a price and at least one seat.');
  }
  if (terms.creatorShareBp > 10_000) {
    throw new RangeError('A share cannot be more than the whole.');
  }

  // BigInt throughout: a lakh of rupees across two hundred seats at 18% is
  // past the point where a float stays exact in the intermediate product.
  const price = BigInt(terms.unitPricePaise) * BigInt(terms.seats);
  const tax = (price * BigInt(terms.gstRateBp) + WHOLE / 2n) / WHOLE;
  const creator = (price * BigInt(terms.creatorShareBp)) / WHOLE;
  const school = price - creator;

  const out = {
    pricePaise: Number(price),
    taxPaise: Number(tax),
    totalPaise: Number(price + tax),
    creatorPaise: Number(creator),
    schoolPaise: Number(school),
  };
  if (!Number.isSafeInteger(out.totalPaise)) {
    throw new RangeError('That sale is too large to be represented exactly.');
  }
  return out;
}

/**
 * The platform's commission on a network sale (S2-PAY-14, ADR-0015).
 *
 * Two more roundings, each with one rule, and 0101 checks both in the
 * database:
 *
 * **The commission is floored**, on the taxable value and never on the GST
 * the learner paid - that is the exchequer's. The leftover fraction of a
 * paisa stays with the seller, as the creator's share leaves it with the
 * school: the seller is the supplier and the party the money settles to.
 *
 * **GST on the commission rounds half up**, on the commission as a whole.
 *
 * The platform's leg is the two together; the seller's leg is the rest of the
 * order total, so the two legs sum to the payment exactly. A leg of nothing is
 * no leg: Route refuses a transfer of zero.
 */
export interface CommissionTerms {
  readonly rateBp: number;
  readonly gstRateBp: number;
}

export interface CommissionAmounts {
  readonly commissionPaise: number;
  readonly commissionTaxPaise: number;
  /** commission + its GST: what the platform's transfer carries. */
  readonly platformLegPaise: number;
  /** The order total less the platform leg: what the seller's transfer carries. */
  readonly sellerLegPaise: number;
}

/** The commission would take more than the seller keeps. */
export class CommissionExceedsSellerShare extends RangeError {
  constructor(platformLegPaise: number, schoolPaise: number) {
    super(
      `A commission of ${platformLegPaise} paise with its GST is more than the ${schoolPaise} ` +
        'paise the seller keeps after the creator’s share.',
    );
    this.name = 'CommissionExceedsSellerShare';
  }
}

export function commissionAmounts(sale: SaleAmounts, terms: CommissionTerms): CommissionAmounts {
  for (const [name, value] of Object.entries(terms)) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new RangeError(`${name} must be a non-negative whole number, not ${value}`);
    }
  }
  if (terms.rateBp > 5_000) throw new RangeError('A commission above half the price is refused.');
  if (terms.gstRateBp > 2_800) throw new RangeError('No GST rate is above 28%.');

  const commission = (BigInt(sale.pricePaise) * BigInt(terms.rateBp)) / WHOLE;
  const tax = (commission * BigInt(terms.gstRateBp) + WHOLE / 2n) / WHOLE;
  const platformLeg = commission + tax;
  if (platformLeg > BigInt(sale.schoolPaise)) {
    throw new CommissionExceedsSellerShare(Number(platformLeg), sale.schoolPaise);
  }
  return {
    commissionPaise: Number(commission),
    commissionTaxPaise: Number(tax),
    platformLegPaise: Number(platformLeg),
    sellerLegPaise: sale.totalPaise - Number(platformLeg),
  };
}
