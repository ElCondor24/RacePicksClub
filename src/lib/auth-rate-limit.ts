import { getCloudflareContext } from "@opennextjs/cloudflare";
import { headers } from "next/headers";

type Limiter = {limit(input:{key:string}): Promise<{success:boolean}>};
type Bindings = {AUTH_REQUIRE_EDGE_LIMIT?:string; AUTH_VISITOR?:Limiter; AUTH_TOTAL?:Limiter};
export type AuthOperation = "login" | "activate";

export async function allowAuthAttempt(operation: AuthOperation): Promise<boolean> {
  const {env} = await getCloudflareContext({async:true});
  const {AUTH_REQUIRE_EDGE_LIMIT:required,AUTH_VISITOR:visitor,AUTH_TOTAL:total} = env as Bindings;
  if (!visitor || !total) return required !== "1";
  // Use Cloudflare's client address; never trust user-supplied forwarding chains.
  const ip = (await headers()).get("CF-Connecting-IP") || "unknown";
  const [perVisitor, aggregate] = await Promise.all([
    visitor.limit({key:operation+":"+ip}),
    total.limit({key:operation}),
  ]);
  return perVisitor.success && aggregate.success;
}
