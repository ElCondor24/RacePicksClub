"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { AUTO_RULE_OPTIONS, validateAutoRules } from "./auto-tickets";
import { parseRaceImportCsv } from "./race-import-csv";
import { isPredictionClosedError, PredictionConflictError, PREDICTION_CLOSED_MESSAGE } from "./prediction-lock";
import { AutoBudgetError } from "./purchase";
import {
  addGroupMember,
  createGroup,
  createRace,
  renameGroupMember,
  savePredictionComment,
  updatePredictionMark,
  setGroupMemberActive,
  settleRace,
} from "./db";
import { memberCookieName, memberCookieOptions } from "./session";
import { getLoginAccount, requireGroupAction } from "./group-access";

function isRedirectError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    String((error as { digest?: string }).digest).startsWith("NEXT_REDIRECT")
  );
}

function message(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export async function createGroupAction(
  _prev: { error: string } | void,
  form: FormData,
): Promise<{ error: string } | void> {
  try {
    const account = await getLoginAccount();
    if (!account) redirect("/login");
    if (account.can_create_groups !== 1) return { error: "グループを作成する権限がありません。" };
    const mode = form.get("accessMode");
    if (mode !== "login_required" && mode !== "legacy_link") {
      return { error: "グループのログイン設定を選んでください。" };
    }
    const id = await createGroup(account.id, mode);
    redirect(`/g/${id}`);
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error("createGroupAction", error);
    return { error: message(error, "グループを作れませんでした") };
  }
}

export async function createRaceAction(groupId: string, _state: { error?: string }, formData: FormData) {
  const field = (name: string) => String(formData.get(name) ?? "").trim();
  const list = (name: string) => [...new Set(formData.getAll(name).map((value) => String(value).trim()).filter(Boolean))];
  try {
    await requireGroupAction(groupId, { admin: true });
    const imported = parseRaceImportCsv(field("csv"));
    const memberIds = list("memberId");
    const newNames = list("newMember");
    const count = memberIds.length + newNames.length;
    if (count < 2 || count > 12) throw new Error("参加メンバーは2〜12人にしてください");
    if (newNames.some((name) => name.length > 20)) throw new Error("メンバー名は20文字以内にしてください");

    const grantPt = Number(field("grantPt").replace(/,/g, ""));
    if (!Number.isSafeInteger(grantPt) || grantPt < 100 || grantPt % 100 !== 0) {
      throw new Error("付与PTは100PT単位で、100PT以上を指定してください");
    }

    const autoRules = field("autoEnabled") === "on"
      ? Object.fromEntries(AUTO_RULE_OPTIONS.map(([key]) => [key, field("rule_" + key) === "" ? NaN : Number(field("rule_" + key))]))
      : null;
    if (autoRules) validateAutoRules(autoRules);

    const raceId = await createRace({ groupId, ...imported, memberIds, newNames, grantPt, autoRules });
    redirect(`/g/${groupId}/r/${raceId}`);
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { error: message(error, "レースを作成できませんでした") };
  }
}

export async function selectMemberAction(groupId: string, memberId: string) {
  await requireGroupAction(groupId, { legacyOnly: true });
  const jar = await cookies();
  const name = memberCookieName(groupId);
  const options = memberCookieOptions(groupId);
  if (!memberId) {
    jar.set(name, "", { ...options, maxAge: 0 });
  } else {
    jar.set(name, memberId, options);
  }
  revalidatePath(`/g/${groupId}`, "layout");
}

export type PredictionState = { error?: string; closed?: boolean };

async function editPrediction(groupId: string, raceId: string, save: () => Promise<void>): Promise<PredictionState> {
  try {
    await save();
    revalidatePath(`/g/${groupId}/r/${raceId}`);
    return {};
  } catch (error) {
    if (isPredictionClosedError(error)) {
      revalidatePath(`/g/${groupId}/r/${raceId}`);
      return { closed: true, error: PREDICTION_CLOSED_MESSAGE };
    }
    if (error instanceof PredictionConflictError) {
      revalidatePath(`/g/${groupId}/r/${raceId}`);
      return { error: error.message };
    }
    if (error instanceof AutoBudgetError) return { error: error.message };
    console.error("editPrediction", error);
    return { error: "予想を保存できませんでした。" };
  }
}

export async function setMarkAction(
  groupId: string,
  raceId: string,
  memberId: string,
  horseNum: number,
  mark: string,
): Promise<PredictionState> {
  return editPrediction(groupId, raceId, async () => {
    await requireGroupAction(groupId, { memberId });
    await updatePredictionMark({ groupId, raceId, memberId }, horseNum, mark);
  });
}

export async function saveCommentAction(
  groupId: string,
  raceId: string,
  memberId: string,
  comment: string,
): Promise<PredictionState> {
  return editPrediction(groupId, raceId, async () => {
    await requireGroupAction(groupId, { memberId });
    await savePredictionComment({ groupId, raceId, memberId }, comment);
  });
}

export type SettleState = { error?: string };

export async function settleRaceAction(
  groupId: string,
  raceId: string,
  _prev: SettleState | undefined,
  formData: FormData,
): Promise<SettleState> {
  try {
    await requireGroupAction(groupId, { admin: true });
    const csv = String(formData.get("csv") ?? "");
    await settleRace(groupId, raceId, csv);
    revalidatePath(`/g/${groupId}`, "layout");
    redirect(`/g/${groupId}/r/${raceId}`);
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error("settleRaceAction", error);
    return { error: message(error, "結果を確定できませんでした") };
  }
}

export type MemberState = { error?: string };

export async function addMemberAction(
  groupId: string,
  _prev: MemberState | undefined,
  formData: FormData,
): Promise<MemberState> {
  try {
    await requireGroupAction(groupId, { admin: true });
    const name = String(formData.get("name") ?? "").trim();
    if (!name) throw new Error("名前を入れてください");
    if (name.length > 20) throw new Error("名前は20文字までです");
    await addGroupMember(groupId, name);
    revalidatePath(`/g/${groupId}`, "layout");
    return {};
  } catch (error) {
    console.error("addMemberAction", error);
    return { error: message(error, "メンバーを追加できませんでした") };
  }
}

export async function renameMemberAction(
  groupId: string,
  memberId: string,
  name: string,
): Promise<MemberState> {
  try {
    await requireGroupAction(groupId, { admin: true });
    const trimmed = name.trim();
    if (!trimmed) throw new Error("名前を入れてください");
    if (trimmed.length > 20) throw new Error("名前は20文字までです");
    await renameGroupMember(groupId, memberId, trimmed);
    revalidatePath(`/g/${groupId}`, "layout");
    return {};
  } catch (error) {
    console.error("renameMemberAction", error);
    return { error: message(error, "名前を変更できませんでした") };
  }
}

export async function setMemberActiveAction(
  groupId: string,
  memberId: string,
  active: boolean,
): Promise<MemberState> {
  try {
    await requireGroupAction(groupId, { admin: true });
    await setGroupMemberActive(groupId, memberId, active);
    revalidatePath(`/g/${groupId}`, "layout");
    return {};
  } catch (error) {
    console.error("setMemberActiveAction", error);
    return { error: message(error, "状態を変更できませんでした") };
  }
}
