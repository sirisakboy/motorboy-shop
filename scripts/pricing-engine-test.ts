import { enrichInvoiceItemsWithInventoryCost } from '../src/services/invoiceMath';
import { THAILAND_PRICING_REFERENCE as TH } from '../src/data/thailandPricingReference';
import {
  calculateFuelCostSatang,
  calculateLaborPrice,
  calculatePriceQuote,
  allocateMonthlyCost,
  formatSatang,
  parseMoneyToSatang,
  PricingError,
  requireKnownCost,
} from '../src/services/pricingEngine';

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else {
    failed++;
    console.error('FAIL', name, 'actual=', actual, 'expected=', expected);
  }
}
function throwsCode(name: string, run: () => unknown, code: string) {
  try { run(); failed++; console.error('FAIL', name, 'did not throw'); }
  catch (error) { check(name, error instanceof PricingError ? error.code : String(error), code); }
}

check('money parser 12.34 THB => 1234 satang', parseMoneyToSatang('12.34'), 1234);
check('money parser integer THB => satang', parseMoneyToSatang('125'), 12500);
check('money formatter', formatSatang(1234), '12.34');
throwsCode('reject fractions beyond satang', () => parseMoneyToSatang('1.234'), 'INVALID_MONEY');
throwsCode('unknown cost blocks pricing', () => requireKnownCost(null, 'หัวเทียน'), 'COST_UNKNOWN');
check('known cost remains exact', requireKnownCost(1299, 'หัวเทียน'), 1299);
check('overhead allocated by productive minutes', allocateMonthlyCost({
  monthlyCostSatang: 600000, jobMinutes: 90, productiveMinutesPerMonth: 6000,
}), 9000);
check('fuel cost 12 km at 30 km/L and 39 THB/L', calculateFuelCostSatang({
  distanceMeters: 12000, fuelPriceSatangPerLitre: 3900, efficiencyMilliKmPerLitre: 30000,
}), 1560);

const vatIncluded = calculatePriceQuote({
  directCostSatang: 10000,
  allocatedOverheadSatang: 2000,
  targetMarginBps: 2500,
  tax: { vatRegistered: true, vatRateBps: 700, priceIncludesVat: true },
});
check('gross margin floor before VAT', vatIncluded.netPriceSatang, 16000);
check('VAT included total', vatIncluded.customerTotalSatang, 17120);
check('VAT included component', vatIncluded.vatSatang, 1120);
check('profit excludes output VAT', vatIncluded.grossProfitSatang, 4000);

const vatExcluded = calculatePriceQuote({
  directCostSatang: 10000,
  allocatedOverheadSatang: 2000,
  targetMarginBps: 2500,
  tax: { vatRegistered: true, vatRateBps: 700, priceIncludesVat: false },
});
check('VAT excluded customer total', vatExcluded.customerTotalSatang, 17120);
check('VAT excluded component', vatExcluded.vatSatang, 1120);

const noVat = calculatePriceQuote({
  directCostSatang: 10000,
  targetMarginBps: 2500,
  tax: { vatRegistered: false, vatRateBps: 700, priceIncludesVat: false },
});
check('non-registered business does not add VAT', noVat.customerTotalSatang, 13334);
check('non-registered VAT is zero', noVat.vatSatang, 0);

const labor = calculateLaborPrice({
  loadedMonthlyLaborCostSatang: 1500000,
  monthlyOperatingOverheadSatang: 600000,
  productiveMinutesPerMonth: 6000,
  jobMinutes: 90,
  consumablesSatang: 2000,
  equipmentDepreciationSatang: 1000,
  targetMarginBps: 3000,
  tax: { vatRegistered: false, vatRateBps: 700, priceIncludesVat: false },
});
check('labor direct cost allocation', labor.costSatang, 34500);
check('labor quote rounds upward', labor.netPriceSatang, 49286);
throwsCode('reject 100 percent margin', () => calculatePriceQuote({
  directCostSatang: 100,
  targetMarginBps: 10000,
  tax: { vatRegistered: false, vatRateBps: 0, priceIncludesVat: false },
}), 'INVALID_MARGIN');
throwsCode('reject negative VAT', () => calculatePriceQuote({
  directCostSatang: 100,
  targetMarginBps: 1000,
  tax: { vatRegistered: true, vatRateBps: -1, priceIncludesVat: false },
}), 'INVALID_VAT_RATE');
throwsCode('reject VAT inclusive when not registered', () => calculatePriceQuote({
  directCostSatang: 100,
  targetMarginBps: 1000,
  tax: { vatRegistered: false, vatRateBps: 700, priceIncludesVat: true },
}), 'INVALID_TAX_MODE');

const unknownCostItem = enrichInvoiceItemsWithInventoryCost(
  [{ name: 'หัวเทียน', cost: 0, type: 'part' as const }],
  [{ id: 'p1', name: 'หัวเทียน', partNo: 'P1', category: 'ไฟ', stock: 1, minThreshold: 0, costPrice: 100, costPriceKnown: false, sellPrice: 150 }],
);
check('unverified inventory cost is not injected into invoice', unknownCostItem[0]?.cost, 0);
const verifiedCostItem = enrichInvoiceItemsWithInventoryCost(
  [{ name: 'หัวเทียน', cost: 0, type: 'part' as const }],
  [{ id: 'p2', name: 'หัวเทียน', partNo: 'P2', category: 'ไฟ', stock: 1, minThreshold: 0, costPrice: 100, costPriceKnown: true, sellPrice: 150 }],
);
check('verified inventory cost is injected into invoice', verifiedCostItem[0]?.cost, 100);

check('Thailand wage reference has all published rate bands', TH.minimumWage.groups.length, 17);
check('Thailand VAT reference is 7 percent', TH.vat.rateBps, 700);
check('Thailand VAT reference ends 2027-09-30', TH.vat.effectiveTo, '2027-09-30');
check('PEA Ft reference is 0.1623 THB/kWh scaled', TH.electricity.ft.rateBahtPerKwhTenThousandths, 1623);
check('EPPO Gasohol 95 snapshot', TH.fuel.pricesSatangPerLitre.gasohol95, 3819);
check('PWA tariff requires regional lookup', TH.water.note.includes('no national average'), true);

console.log(`Pricing engine: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
