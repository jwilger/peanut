import {
  clampThinkingLevel,
  getSupportedThinkingLevels,
  type Api,
  type Model,
  type ModelThinkingLevel,
  type ThinkingLevelMap,
} from "@earendil-works/pi-ai";

// The parts of a catalog model that drive thinking decisions. Peanut sees
// these through fixtures and the model registry, so the full Model type is
// not required; pi-ai only reads these fields.
export type ThinkingModel = {
  reasoning?: boolean;
  thinkingLevelMap?: ThinkingLevelMap;
};

// pi-ai is the authority on which thinking levels a model supports: null map
// entries are unsupported and xhigh/max need explicit opt-in. Non-reasoning
// models run with thinking off; older fixtures omit reasoning metadata.
export const supportedThinkingLevels = (
  model: ThinkingModel,
): ModelThinkingLevel[] =>
  model.reasoning
    ? getSupportedThinkingLevels(model as Model<Api>)
    : (["off"] as ModelThinkingLevel[]);

export const clampThinking = (
  model: ThinkingModel,
  level: ModelThinkingLevel,
): ModelThinkingLevel =>
  model.reasoning === undefined
    ? level
    : clampThinkingLevel(model as Model<Api>, level);
