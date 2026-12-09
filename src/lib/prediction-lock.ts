export const PREDICTION_CLOSED_MESSAGE = "締切後または確定済みのため、予想を変更できません。";
const TRIGGER_ERROR = "PREDICTION_EDIT_CLOSED";

export class PredictionClosedError extends Error {
  constructor() {
    super(PREDICTION_CLOSED_MESSAGE);
    this.name = "PredictionClosedError";
  }
}

export class PredictionConflictError extends Error {
  constructor() {
    super("印・投入PT・残高が別の操作で更新されました。画面を開き直してもう一度お試しください。");
    this.name = "PredictionConflictError";
  }
}

export function isPredictionClosedError(error: unknown): boolean {
  return error instanceof PredictionClosedError || String(error).includes(TRIGGER_ERROR) ||
    String(error).includes("締切後または確定済みのため印を変更できません");
}
