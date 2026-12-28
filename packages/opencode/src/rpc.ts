import { Rpc } from "@opencode/plugin/rpc";

const changeSchema = {
  type: "object",
  properties: {
    path: { type: "string" },
    before: { type: "string" },
    json: { type: "string" },
  },
  required: ["path", "json"],
  additionalProperties: false,
} as const;

const errorDetail = {
  type: "object",
  properties: { detail: { type: "string" } },
  additionalProperties: false,
} as const;

export const PeanutRpc = Rpc.define({
  id: "peanut",
  methods: {
    getState: {
      input: {
        type: "object",
        properties: { sessionID: { type: "string" } },
        required: ["sessionID"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          role: { type: "string" },
          mode: { type: "string", enum: ["auto", "pinned", "off"] },
          setupActive: { type: "boolean" },
          hasPersonalDraft: { type: "boolean" },
          hasProjectDraft: { type: "boolean" },
        },
        required: [
          "mode",
          "setupActive",
          "hasPersonalDraft",
          "hasProjectDraft",
        ],
        additionalProperties: false,
      },
    },
    getPendingDraft: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          scope: { type: "string", enum: ["personal", "project"] },
        },
        required: ["sessionID", "scope"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          change: changeSchema,
          notes: { type: "string" },
        },
        required: ["change", "notes"],
        additionalProperties: false,
      },
      errors: {
        no_draft: errorDetail,
        invalid: errorDetail,
      },
    },
    commitDraft: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          scope: { type: "string", enum: ["personal", "project"] },
        },
        required: ["sessionID", "scope"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { message: { type: "string" } },
        required: ["message"],
        additionalProperties: false,
      },
      errors: {
        stale: errorDetail,
        invalid: errorDetail,
      },
    },
    getManualPersonalInputs: {
      input: {
        type: "object",
        properties: { sessionID: { type: "string" } },
        required: ["sessionID"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          path: { type: "string" },
          before: { type: "string" },
          existing: { type: "object" },
          current: { type: "string" },
          minimum: { type: "number" },
          models: {
            type: "array",
            items: {
              type: "object",
              properties: {
                provider: { type: "string" },
                id: { type: "string" },
                contextWindow: { type: "number" },
                reasoning: { type: "boolean" },
                variants: { type: "array", items: { type: "string" } },
                cost: {
                  type: "object",
                  properties: { input: { type: "number" } },
                  required: ["input"],
                  additionalProperties: false,
                },
              },
              required: ["provider", "id", "contextWindow"],
              additionalProperties: false,
            },
          },
        },
        required: ["path", "existing", "minimum", "models"],
        additionalProperties: false,
      },
      errors: {
        invalid: errorDetail,
      },
    },
    prepareManualPersonal: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          sort: { type: "boolean" },
          answers: {
            type: "object",
            properties: {
              local: { type: "array", items: { type: "string" } },
              subscriptions: { type: "array", items: { type: "string" } },
              providers: { type: "array", items: { type: "string" } },
              priority: { type: "string", enum: ["quality", "economy"] },
            },
            required: ["local", "subscriptions", "providers", "priority"],
            additionalProperties: false,
          },
          path: { type: "string" },
          before: { type: "string" },
          existing: { type: "object" },
        },
        required: ["sessionID", "sort", "answers", "path", "existing"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          change: changeSchema,
          notes: { type: "string" },
        },
        required: ["change", "notes"],
        additionalProperties: false,
      },
      errors: {
        invalid: errorDetail,
      },
    },
    getManualProjectInputs: {
      input: {
        type: "object",
        properties: { sessionID: { type: "string" } },
        required: ["sessionID"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          path: { type: "string" },
          legacy: { type: "boolean" },
          before: { type: "string" },
          existing: { type: "object" },
          discovery: {
            type: "object",
            properties: {
              lockfile: { type: "string" },
              manager: { type: "string" },
              testDirs: { type: "array", items: { type: "string" } },
              hasTest: { type: "boolean" },
              hasCheck: { type: "boolean" },
            },
            required: ["manager", "testDirs", "hasTest", "hasCheck"],
            additionalProperties: false,
          },
        },
        required: ["path", "legacy", "existing", "discovery"],
        additionalProperties: false,
      },
      errors: {
        invalid: errorDetail,
      },
    },
    prepareManualProject: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          path: { type: "string" },
          before: { type: "string" },
          existing: { type: "object" },
          checks: { type: "object" },
          paths: { type: "object" },
          preview: { type: "string" },
        },
        required: [
          "sessionID",
          "path",
          "existing",
          "checks",
          "paths",
          "preview",
        ],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          change: changeSchema,
          notes: { type: "string" },
        },
        required: ["change", "notes"],
        additionalProperties: false,
      },
      errors: {
        invalid: errorDetail,
      },
    },
    commitManualChange: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          scope: { type: "string", enum: ["personal", "project"] },
          change: changeSchema,
          legacy: { type: "boolean" },
        },
        required: ["sessionID", "scope", "change"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { message: { type: "string" } },
        required: ["message"],
        additionalProperties: false,
      },
      errors: {
        stale: errorDetail,
        invalid: errorDetail,
      },
    },
    runPeanutCommand: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          args: { type: "string" },
        },
        required: ["sessionID", "args"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { message: { type: "string" } },
        additionalProperties: false,
      },
      errors: {
        invalid: errorDetail,
      },
    },
  },
  events: {
    stateChanged: {
      schema: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          role: { type: "string" },
          mode: { type: "string", enum: ["auto", "pinned", "off"] },
          setupActive: { type: "boolean" },
        },
        required: ["sessionID", "mode", "setupActive"],
        additionalProperties: false,
      },
    },
    notify: {
      schema: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          message: { type: "string" },
          variant: {
            type: "string",
            enum: ["info", "warning", "error", "success"],
          },
        },
        required: ["sessionID", "message", "variant"],
        additionalProperties: false,
      },
    },
  },
});
