"use server";

import { redirect } from "next/navigation";
import { allowAuthAttempt } from "./auth-rate-limit";
import { endLogin, passwordLogin, loginDestination } from "./group-access";

export type LoginState = { error?: string };

export async function loginAction(group: string, _state: LoginState, data: FormData): Promise<LoginState> {
  const id = data.get("loginId");
  const password = data.get("password");
  let ok = false;
  try {
    if (typeof id === "string" && typeof password === "string" && id.length <= 48 && password.length <= 256) {
      if (!await allowAuthAttempt("login")) return { error: "操作が集中しています。1分ほど空けてお試しください。" };
      ok = await passwordLogin(id, password, data.get("remember") === "on");
    }
  } catch {
    return { error: "現在ログインできません。時間をおくか、運営者にご確認ください。" };
  }
  if (!ok) return { error: "IDまたはパスワードを確認してください。続けて失敗した場合は1分ほど空けてお試しください。" };
  redirect(loginDestination(group));
}

export async function logoutAction() {
  await endLogin();
  redirect("/");
}
