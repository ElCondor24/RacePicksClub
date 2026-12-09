"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { addManualTickets, removeManualTicket, switchToManualPurchase, setAutoPurchaseBudget, type PurchaseTarget } from "./db";
import { isPredictionClosedError, PredictionConflictError, PREDICTION_CLOSED_MESSAGE } from "./prediction-lock";
import { getSelectedMemberId } from "./session";
import { requireGroupAction } from "./group-access";

export type PurchaseActionState = { error?: string; saved?: boolean };

async function purchaseAction(groupId: string, raceId: string, run: (target: PurchaseTarget) => Promise<void>): Promise<PurchaseActionState> {
  try {
    const access = await requireGroupAction(groupId);
    const memberId = access.mode === "login_required" ? access.memberId : await getSelectedMemberId(groupId);
    if (!memberId) return { error: "入力するメンバーを選んでください。" };
    await run({ groupId, raceId, memberId });
    revalidatePath(`/g/${groupId}/r/${raceId}`, "page");
    revalidatePath(`/g/${groupId}/r/${raceId}/predict`, "page");
    return { saved: true };
  } catch (error) {
    if (isPredictionClosedError(error)) return { error: PREDICTION_CLOSED_MESSAGE };
    if (error instanceof PredictionConflictError) {
      revalidatePath(`/g/${groupId}/r/${raceId}/predict`, "page");
      return { error: error.message };
    }
    if (error instanceof Error && !/D1_ERROR|SQLITE|binding/i.test(error.message)) return { error: error.message };
    return { error: "買い目を更新できませんでした。" };
  }
}

export async function switchToManualPurchaseAction(groupId: string, raceId: string, _state: PurchaseActionState) {
  const result = await purchaseAction(groupId, raceId, switchToManualPurchase);
  if (result.saved) redirect(`/g/${groupId}/r/${raceId}/predict`);
  return result;
}

export async function addManualTicketsAction(
  groupId: string, raceId: string, ticketType: string, combos: string[], ptPerTicket: number,
) {
  return purchaseAction(groupId, raceId, (target) => addManualTickets(target, ticketType, combos, ptPerTicket));
}

export async function removeManualTicketAction(
  groupId: string, raceId: string, _state: PurchaseActionState, form: FormData,
) {
  return purchaseAction(groupId, raceId, (target) => removeManualTicket(target, String(form.get("ticketId") ?? "")));
}

export async function saveAutoBudgetAction(
  groupId: string, raceId: string, _state: PurchaseActionState, form: FormData,
) {
  const result = await purchaseAction(groupId, raceId, (target) => setAutoPurchaseBudget(target, String(form.get("autoBudgetPt") ?? "")));
  if (result.saved) redirect(`/g/${groupId}/r/${raceId}/predict`);
  return result;
}
