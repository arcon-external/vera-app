import type { DetailsState } from "../components/DetailsPanel";
import type { EditorItem } from "../components/ItemEditor";
import { TUTORIAL_CUSTOMER, TUTORIAL_SUBJECT } from "./tutorialData";

export const TUTORIAL_QUOTATION_CUSTOMER_ID = 9001;

export const TUTORIAL_QUOTATION_CUSTOMER_OPTIONS = [
  { value: TUTORIAL_QUOTATION_CUSTOMER_ID, label: TUTORIAL_CUSTOMER },
] as const;

export function blankPracticeItem(key: number, uom: string): EditorItem {
  return {
    key,
    no: 0,
    description: "",
    bullets: [],
    qty: "1",
    uom,
    unitPrice: "",
    marginEnabled: false,
    marginPercent: "0",
    discountEnabled: false,
    discountPercent: "0",
    subItems: [],
    showSubPrices: false,
  };
}

export function tutorialQuotationDetails(): DetailsState {
  return {
    subject: TUTORIAL_SUBJECT,
    recipientName: "Practice Recipient (MOCK)",
    validity: 30,
    paymentTerm: 90,
    leadTimeYears: 0,
    leadTimeMonths: 0,
    leadTimeWeeks: 0,
    leadTimeDays: 0,
    discountPercent: 0,
    incoterm: "EXW",
    taxZone: "FTZ",
    taxType: "Goods",
    serviceCategory: "",
    note: "Practice note (MOCK). Safe to edit and format.",
  };
}

export function tutorialQuotationItems(uom: string): EditorItem[] {
  return [
    {
      key: 1,
      no: 0,
      description: "Tutorial installation service (MOCK)",
      bullets: ["Practice scope line (MOCK)"],
      qty: "2",
      uom,
      unitPrice: "5000000",
      marginEnabled: true,
      marginPercent: "15",
      discountEnabled: false,
      discountPercent: "10",
      subItems: [],
      showSubPrices: false,
    },
    {
      key: 2,
      no: 0,
      description: "Tutorial equipment package (MOCK)",
      bullets: [],
      qty: "1",
      uom,
      unitPrice: "",
      marginEnabled: false,
      marginPercent: "0",
      discountEnabled: false,
      discountPercent: "0",
      showSubPrices: true,
      subItems: [
        {
          id: 1,
          no: 0,
          description: "Tutorial panel A (MOCK)",
          qty: "2",
          uom,
          unitCost: "2500000",
          marginEnabled: true,
          marginPercent: "10",
          discountEnabled: false,
          discountPercent: "0",
          bullets: ["Practice scope A (MOCK)"],
        },
        {
          id: 2,
          no: 0,
          description: "Tutorial panel B (MOCK)",
          qty: "1",
          uom,
          unitCost: "1750000",
          marginEnabled: false,
          marginPercent: "0",
          discountEnabled: true,
          discountPercent: "5",
          bullets: [],
        },
      ],
    },
  ];
}
