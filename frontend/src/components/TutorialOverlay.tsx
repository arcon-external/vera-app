import type { AppPage } from "../poLeaveGuard";
import type { FeaturesTutorialWorkspace } from "../featuresTutorial";
import { FeaturesTutorial } from "./FeaturesTutorial";
import { PURCHASE_ORDER_TUTORIAL_STEPS } from "../featuresTutorial/purchaseOrderSteps";
import { QUOTATION_TUTORIAL_STEPS } from "../featuresTutorial/quotationSteps";

export function TutorialOverlay({
  workspace,
  onNavigate,
  onClose,
  onReveal,
  onAction,
}: {
  workspace: FeaturesTutorialWorkspace;
  onNavigate: (page: AppPage) => void;
  onClose: (reason: "finished" | "skipped") => void;
  onReveal: (reveal: string | null) => void;
  onAction: (action: string) => void;
}) {
  return (
    <FeaturesTutorial
      workspace={workspace}
      steps={
        workspace === "quotation"
          ? QUOTATION_TUTORIAL_STEPS
          : PURCHASE_ORDER_TUTORIAL_STEPS
      }
      onNavigate={onNavigate}
      onClose={onClose}
      onReveal={onReveal}
      onAction={onAction}
    />
  );
}
