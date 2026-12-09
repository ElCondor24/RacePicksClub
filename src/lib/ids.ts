import { customAlphabet } from "nanoid";

const alphabet = "0123456789abcdefghijklmnopqrstuvwxyz";

export const newGroupId = customAlphabet(alphabet, 12);
export const newRaceId = customAlphabet(alphabet, 10);
export const newMemberId = customAlphabet(alphabet, 10);
export const newTicketId = customAlphabet(alphabet, 12);
