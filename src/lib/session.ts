import { cookies } from "next/headers";

export function memberCookieName(groupId: string) {
  return `yosohyo-member-${groupId}`;
}

/** 選択中のメンバー（group_members.id）。認証ではなく、誰として入力するかの記憶。 */
export async function getSelectedMemberId(groupId: string): Promise<string | null> {
  const jar = await cookies();
  return jar.get(memberCookieName(groupId))?.value ?? null;
}

export function memberCookieOptions(groupId: string) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: `/g/${groupId}`,
    maxAge: 60 * 60 * 24 * 400,
  };
}
