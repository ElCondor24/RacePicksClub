import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const loginIdPattern = /^[a-z0-9][a-z0-9_-]{2,47}$/;
const passwordPattern = /^[A-Za-z0-9_-]{24}$/;
const sha256Hex = /^[a-f0-9]{64}$/;

/** @param {string} value */
export function normalizeLoginId(value) {
  const id = value.trim().toLowerCase();
  return loginIdPattern.test(id) ? id : "";
}

/** @param {string} password */
export function isGeneratedPasswordShape(password) {
  return passwordPattern.test(password);
}

/** @param {string} salt @param {string} password */
function verifierFor(salt, password) {
  // Only credentials minted by issuePassword() can be provisioned. The
  // password has 144 random bits, not human-chosen password entropy.
  return createHash("sha256").update("race-picks-club/password/v1\0").update(salt)
    .update("\0").update(password).digest("hex");
}

export function issuePassword() {
  const password = randomBytes(18).toString("base64url");
  const salt = randomBytes(16).toString("hex");
  return { password, salt, verifier: verifierFor(salt, password) };
}

/** @param {string} password @param {string} salt @param {string} verifier */
export function verifyGeneratedPassword(password, salt, verifier) {
  const actual = Buffer.from(verifierFor(salt, password), "hex");
  const expected = Buffer.from(sha256Hex.test(verifier) ? verifier : "0".repeat(64), "hex");
  return timingSafeEqual(actual, expected);
}

/** @param {string} password */
export function validPersonalPassword(password) {
  const length = Array.from(password).length;
  return length >= 15 && length <= 128 && Buffer.byteLength(password,"utf8") <= 512;
}
/** @param {string} password @param {string} salt */
function derivePersonal(password,salt) {
  // scrypt: OWASP minimum equivalent using 16 MiB and five parallelization rounds.
  return new Promise((resolve,reject) => scrypt(password,Buffer.from(salt,"hex"),32,
    {N:16384,r:8,p:5,maxmem:32*1024*1024},(err,key)=>err?reject(err):resolve(key.toString("hex"))));
}
/** @param {string} password */
export async function hashPersonalPassword(password) {
  if (!validPersonalPassword(password)) throw new Error("Unsupported password length");
  const salt=randomBytes(16).toString("hex");
  return {salt,verifier:await derivePersonal(password,salt)};
}
/** @param {string} password @param {string} salt @param {string} verifier */
export async function verifyPersonalPassword(password,salt,verifier) {
  if(!validPersonalPassword(password)||!/^[a-f0-9]{32}$/.test(salt)||!sha256Hex.test(verifier)) return false;
  const actual=await derivePersonal(password,salt);
  return timingSafeEqual(Buffer.from(actual,"hex"),Buffer.from(verifier,"hex"));
}
