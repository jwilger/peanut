import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { finishResult, validateFinishSummary } from "peanut-core/finish";

export { finishResult };

export default function resultTool(pi: ExtensionAPI) {
  pi.registerTool({
    name: "finish",
    label: "Finish",
    exposure: "model-only",
    description: "Submit the final task result and stop.",
    promptSnippet: "Submit the final result",
    promptGuidelines: [
      "Always call finish alone as your last action, including when blocked or refusing.",
    ],
    parameters: finishResult,
    async execute(_id, details) {
      validateFinishSummary(details.summary);
      return {
        content: [{ type: "text", text: "Result submitted." }],
        details,
        terminate: true,
      };
    },
  });
}
