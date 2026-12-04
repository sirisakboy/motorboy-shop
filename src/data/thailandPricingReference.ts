/**
 * Dated Thailand reference rates for pricing setup.
 * These are legal/market reference values, not the shop's actual payroll or utility costs.
 * Values are intentionally integer-scaled; import into D1 with source + effective dates.
 */
export const THAILAND_PRICING_REFERENCE = {
  checkedOn: '2026-12-04',
  currency: 'THB',
  minimumWage: {
    notification: 'Wage Committee Notification No. 14',
    effectiveFrom: '2025-07-01',
    sourceUrl: 'https://www.mol.go.th/อัตราค่าจ้างขั้นต่ำ',
    groups: [
      { dailyBaht: 400, areas: ['Bangkok', 'Chachoengsao', 'Chonburi', 'Phuket', 'Rayong', 'Koh Samui (Surat Thani)'] },
      { dailyBaht: 380, areas: ['Mueang Chiang Mai district', 'Hat Yai district (Songkhla)'] },
      { dailyBaht: 372, areas: ['Nakhon Pathom', 'Nonthaburi', 'Pathum Thani', 'Samut Prakan', 'Samut Sakhon'] },
      { dailyBaht: 359, areas: ['Nakhon Ratchasima'] },
      { dailyBaht: 358, areas: ['Samut Songkhram'] },
      { dailyBaht: 357, areas: ['Khon Kaen', 'Chiang Mai (except Mueang district)', 'Prachin Buri', 'Phra Nakhon Si Ayutthaya', 'Saraburi'] },
      { dailyBaht: 356, areas: ['Lop Buri'] },
      { dailyBaht: 355, areas: ['Nakhon Nayok', 'Suphan Buri', 'Nong Khai'] },
      { dailyBaht: 354, areas: ['Krabi', 'Trat'] },
      { dailyBaht: 352, areas: ['Kanchanaburi', 'Chanthaburi', 'Chiang Rai', 'Tak', 'Nakhon Phanom', 'Buriram', 'Prachuap Khiri Khan', 'Phang Nga', 'Phitsanulok', 'Mukdahan', 'Sakon Nakhon', 'Songkhla (except Hat Yai)', 'Sa Kaeo', 'Surat Thani (except Koh Samui)', 'Ubon Ratchathani'] },
      { dailyBaht: 351, areas: ['Chumphon', 'Phetchaburi', 'Surin'] },
      { dailyBaht: 350, areas: ['Nakhon Sawan', 'Yasothon', 'Lamphun'] },
      { dailyBaht: 349, areas: ['Kalasin', 'Nakhon Si Thammarat', 'Bueng Kan', 'Phetchabun', 'Roi Et'] },
      { dailyBaht: 348, areas: ['Chai Nat', 'Chaiyaphum', 'Phatthalung', 'Sing Buri', 'Ang Thong'] },
      { dailyBaht: 347, areas: ['Kamphaeng Phet', 'Phichit', 'Maha Sarakham', 'Mae Hong Son', 'Ranong', 'Ratchaburi', 'Lampang', 'Loei', 'Si Sa Ket', 'Satun', 'Sukhothai', 'Nong Bua Lamphu', 'Amnat Charoen', 'Udon Thani', 'Uttaradit', 'Uthai Thani'] },
      { dailyBaht: 345, areas: ['Trang', 'Nan', 'Phayao', 'Phrae'] },
      { dailyBaht: 337, areas: ['Narathiwat', 'Pattani', 'Yala'] },
    ],
    specialBusinessRules: [
      { dailyBaht: 400, categories: ['general hotels', 'service venues'], note: 'Check the legal definition before applying; not a blanket rate for repair shops.' },
    ],
    note: 'Use the exact province/district and current notification. This is a legal floor reference, not a proxy for the shop owner or technician actual labor cost.',
  },
  vat: {
    rateBps: 700,
    effectiveFrom: '2026-10-01',
    effectiveTo: '2027-09-30',
    royalDecree: 'No. 807 B.E. 2569',
    sourceUrl: 'https://www.thaigov.go.th/th/news/166993',
    registrationThresholdAnnualTurnoverBaht: 1800000,
    thresholdSourceUrl: 'https://www.rd.go.th/english/6043.html',
    note: '7% includes local tax. Shop registration status and taxable activity must be confirmed before charging VAT.',
  },
  electricity: {
    provider: 'PEA',
    ft: {
      effectiveFrom: '2026-09-01',
      effectiveTo: '2026-12-31',
      userCategories: ['1', '2', '7'],
      rateBahtPerKwhTenThousandths: 1623,
      scale: 10000,
      sourceUrl: 'https://www.pea.co.th/our-services/tariff/ft-statistics',
      note: 'Ft only; add base tariff, service charges and VAT from the actual bill.',
    },
  },
  fuel: {
    snapshotDate: '2026-12-04',
    source: 'EPPO retail fuel price table',
    sourceUrl: 'https://www.eppo.go.th/data-energy-statistic/energy-price-th/',
    geography: 'Bangkok and vicinity standard retail reference; local tax excluded',
    pricesSatangPerLitre: {
      gasohol95: 3819,
      e20: 2960,
      dieselB7: 3934,
    },
    note: 'Daily reference only. Use shop receipts and actual vehicle/machine consumption for job costing.',
  },
  water: {
    provider: 'PWA',
    sourceUrl: 'https://www.pwa.co.th/contents/service/table-price',
    note: 'Tariff varies by service area and customer class; no national average is seeded. Use the shop bill.',
  },
  payroll: {
    socialSecurity: {
      status: 'requires_official_verification',
      note: 'Do not hardcode a contribution rate or wage ceiling until the effective SSO/Gazette rule and shop employment status are confirmed.',
    },
  },
} as const;
