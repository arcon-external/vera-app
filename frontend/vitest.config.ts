import { defineConfig } from "vitest/config";
import path from "path";

const jsdomIncludes = [
  "src/**/*.dom.test.{ts,tsx}",
  "src/components/DetailsPanel.test.tsx",
  "src/components/PurchaseOrderFulfillmentCard.test.tsx",
  "src/components/PurchaseOrderReportCategoryBrowser.test.tsx",
  "src/components/PurchaseOrderReportChart.embedded.test.tsx",
  "src/components/PurchaseOrderReportMonthAggregate.test.tsx",
  "src/components/PurchaseOrderReportMonthTable.test.tsx",
  "src/components/PurchaseOrderReportOverview.test.tsx",
  "src/components/PurchaseOrderReportPicker.test.tsx",
  "src/components/PurchaseOrderReportsPage.shell.test.tsx",
  "src/components/PurchaseOrderReportsPage.test.tsx",
  "src/components/QuotationDetailPage.test.tsx",
  "src/components/ReconciliationTotalsStrip.test.tsx",
  "src/invalidField.test.ts",
  "src/note.test.ts",
  "src/usePOReportSources.test.ts",
  "src/useReconciliationSession.lines.test.tsx",
];

const resolve = {
  alias: { "@backend": path.resolve(__dirname, "wailsjs/go/") },
};

export default defineConfig({
  resolve,
  test: {
    globals: true,
    projects: [
      {
        resolve,
        test: {
          name: "jsdom",
          globals: true,
          environment: "jsdom",
          include: jsdomIncludes,
        },
      },
      {
        resolve,
        test: {
          name: "node",
          globals: true,
          environment: "node",
          include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
          exclude: jsdomIncludes,
        },
      },
    ],
  },
});
