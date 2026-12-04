/**
 * MotorBoy shared pricing engine.
 * Money is integer satang; percentages are basis points; division rounds upward
 * where rounding down could under-recover cost. Never guess missing costs.
 */
export const PRICING_ENGINE_VERSION = '1.0.0';
export const BASIS_POINTS = 10_000;

export type TaxPolicy = {
  vatRegistered: boolean;
  vatRateBps: number;
  priceIncludesVat: boolean;
};

export type PriceQuote = {
  costSatang: number;
  targetMarginBps: number;
  netPriceSatang: number;
  vatSatang: number;
  customerTotalSatang: number;
  grossProfitSatang: number;
  actualGrossMarginBps: number;
};

export class PricingError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'PricingError';
  }
}

function integer(value: number, field: string, min = 0): number {
  if (!Number.isSafeInteger(value) || value < min) {
    const codeField = field.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');
    throw new PricingError('INVALID_' + codeField, field + ' ต้องเป็นจำนวนเต็มที่ไม่ติดลบ');
  }
  return value;
}

function ceilDiv(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new PricingError('INVALID_DIVISOR', 'ตัวหารต้องมากกว่า 0');
  return (numerator + denominator - 1n) / denominator;
}

function safeNumber(value: bigint, field: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new PricingError('AMOUNT_OVERFLOW', field + ' มีค่าสูงเกินขอบเขตที่รองรับ');
  }
  return Number(value);
}

/** Parse decimal THB without floating-point arithmetic. Accepts at most 2 decimals. */
export function parseMoneyToSatang(raw: string): number {
  const value = raw.trim().replace(/,/g, '');
  const match = value.match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) throw new PricingError('INVALID_MONEY', 'จำนวนเงินต้องเป็นรูปแบบบาทและสตางค์ไม่เกิน 2 ตำแหน่ง');
  const whole = BigInt(match[1]);
  const fraction = BigInt((match[2] || '').padEnd(2, '0') || '0');
  return safeNumber(whole * 100n + fraction, 'money');
}

export function formatSatang(satang: number): string {
  integer(satang, 'satang');
  return (satang / 100).toFixed(2);
}

export function calculateFuelCostSatang(input: {
  distanceMeters: number;
  fuelPriceSatangPerLitre: number;
  efficiencyMilliKmPerLitre: number;
}): number {
  const distance = integer(input.distanceMeters, 'distance');
  const price = integer(input.fuelPriceSatangPerLitre, 'fuel price');
  const efficiency = integer(input.efficiencyMilliKmPerLitre, 'fuel efficiency', 1);
  return safeNumber(ceilDiv(BigInt(distance) * BigInt(price), BigInt(efficiency)), 'fuel cost');
}

export function allocateMonthlyCost(input: {
  monthlyCostSatang: number;
  jobMinutes: number;
  productiveMinutesPerMonth: number;
}): number {
  const cost = integer(input.monthlyCostSatang, 'monthly cost');
  const minutes = integer(input.jobMinutes, 'job minutes');
  const productive = integer(input.productiveMinutesPerMonth, 'productive minutes', 1);
  return safeNumber(ceilDiv(BigInt(cost) * BigInt(minutes), BigInt(productive)), 'allocated cost');
}

export function calculatePriceQuote(input: {
  directCostSatang: number;
  allocatedOverheadSatang?: number;
  consumablesSatang?: number;
  equipmentDepreciationSatang?: number;
  travelCostSatang?: number;
  targetMarginBps: number;
  tax: TaxPolicy;
}): PriceQuote {
  const direct = integer(input.directCostSatang, 'direct cost');
  const overhead = integer(input.allocatedOverheadSatang ?? 0, 'overhead');
  const consumables = integer(input.consumablesSatang ?? 0, 'consumables');
  const equipment = integer(input.equipmentDepreciationSatang ?? 0, 'equipment depreciation');
  const travel = integer(input.travelCostSatang ?? 0, 'travel cost');
  const margin = integer(input.targetMarginBps, 'margin');
  if (margin >= BASIS_POINTS) throw new PricingError('INVALID_MARGIN', 'อัตรากำไรต้องน้อยกว่า 100%');
  const vatRate = integer(input.tax.vatRateBps, 'VAT rate');
  if (vatRate > 2500) throw new PricingError('INVALID_VAT_RATE', 'อัตรา VAT สูงเกินขอบเขตตรวจสอบ');
  if (!input.tax.vatRegistered && input.tax.priceIncludesVat) {
    throw new PricingError('INVALID_TAX_MODE', 'กิจการที่ไม่ได้จด VAT ห้ามตั้งราคาแบบรวม VAT');
  }

  const cost = direct + overhead + consumables + equipment + travel;
  integer(cost, 'total cost');
  const denominator = BigInt(BASIS_POINTS - margin);
  const netPrice = safeNumber(ceilDiv(BigInt(cost) * BigInt(BASIS_POINTS), denominator), 'net price');

  let vat = 0;
  let customerTotal = netPrice;
  if (input.tax.vatRegistered && vatRate > 0) {
    if (input.tax.priceIncludesVat) {
      customerTotal = safeNumber(ceilDiv(BigInt(netPrice) * BigInt(BASIS_POINTS + vatRate), BigInt(BASIS_POINTS)), 'customer total');
      vat = customerTotal - netPrice;
    } else {
      vat = safeNumber(ceilDiv(BigInt(netPrice) * BigInt(vatRate), BigInt(BASIS_POINTS)), 'VAT');
      customerTotal = netPrice + vat;
    }
  }
  integer(customerTotal, 'customer total');
  const profit = netPrice - cost;
  const actualMargin = netPrice === 0 ? 0 : safeNumber((BigInt(profit) * BigInt(BASIS_POINTS)) / BigInt(netPrice), 'actual margin');
  return {
    costSatang: cost,
    targetMarginBps: margin,
    netPriceSatang: netPrice,
    vatSatang: vat,
    customerTotalSatang: customerTotal,
    grossProfitSatang: profit,
    actualGrossMarginBps: actualMargin,
  };
}

export function calculateLaborPrice(input: {
  loadedMonthlyLaborCostSatang: number;
  monthlyOperatingOverheadSatang: number;
  productiveMinutesPerMonth: number;
  jobMinutes: number;
  consumablesSatang?: number;
  equipmentDepreciationSatang?: number;
  travelCostSatang?: number;
  targetMarginBps: number;
  tax: TaxPolicy;
}): PriceQuote {
  const labor = allocateMonthlyCost({
    monthlyCostSatang: integer(input.loadedMonthlyLaborCostSatang, 'loaded labor cost'),
    jobMinutes: input.jobMinutes,
    productiveMinutesPerMonth: input.productiveMinutesPerMonth,
  });
  const overhead = allocateMonthlyCost({
    monthlyCostSatang: integer(input.monthlyOperatingOverheadSatang, 'monthly operating overhead'),
    jobMinutes: input.jobMinutes,
    productiveMinutesPerMonth: input.productiveMinutesPerMonth,
  });
  return calculatePriceQuote({
    directCostSatang: labor,
    allocatedOverheadSatang: overhead,
    consumablesSatang: input.consumablesSatang,
    equipmentDepreciationSatang: input.equipmentDepreciationSatang,
    travelCostSatang: input.travelCostSatang,
    targetMarginBps: input.targetMarginBps,
    tax: input.tax,
  });
}

/** Unknown cost is a hard stop; do not substitute a percentage of the selling price. */
export function requireKnownCost(costSatang: number | null | undefined, itemName: string): number {
  if (costSatang === null || costSatang === undefined) {
    throw new PricingError('COST_UNKNOWN', 'ยังไม่ทราบต้นทุนของ ' + itemName + ' จึงยังยืนยันกำไรหรือราคาขั้นต่ำไม่ได้');
  }
  return integer(costSatang, 'cost');
}
