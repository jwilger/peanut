import type { Plugin } from "@opencode/plugin";
import {
  defaultThinking,
  THINKING_LEVELS,
  type CatalogModel,
  type ThinkingAdapter,
  type ThinkingLevel,
} from "peanut-core/host";

export type OpenCodeModel = Awaited<
  ReturnType<Plugin.Context["model"]["list"]>
>["data"][number];

export function toCatalogModel(model: OpenCodeModel): CatalogModel {
  const variants = model.variants.map((v) => v.id);
  const reasoning = variants.some((v) => v !== "none" && v !== "off");
  return {
    provider: model.providerID,
    id: model.id,
    contextWindow: model.limit.context,
    reasoning,
    variants,
    ...(model.cost[0] ? { cost: { input: model.cost[0].input } } : {}),
  };
}

export function availableChatModels(
  models: readonly OpenCodeModel[],
): CatalogModel[] {
  return models
    .filter(
      (m) => m.enabled && (m.type ?? "chat") === "chat" && m.capabilities.tools,
    )
    .map(toCatalogModel);
}

export const opencodeThinking: ThinkingAdapter = defaultThinking;

export function toOpenCodeVariant(
  model: CatalogModel | undefined,
  thinking: ThinkingLevel,
): string | undefined {
  const variants = model?.variants;
  if (!variants?.length) return undefined;
  const effective = model ? opencodeThinking.clamp(model, thinking) : thinking;
  if (effective === "off") {
    if (variants.includes("none")) return "none";
    if (variants.includes("off")) return "off";
    return undefined;
  }
  if (variants.includes(effective)) return effective;
  return undefined;
}

export function fromOpenCodeVariant(
  variant: string | undefined,
): ThinkingLevel {
  if (!variant || variant === "none" || variant === "off") return "off";
  if ((THINKING_LEVELS as readonly string[]).includes(variant))
    return variant as ThinkingLevel;
  return "medium";
}
