import "server-only";
import { withinLimit } from "@/lib/attempt-limits";
import { createAiSdkAdapter } from "@/lib/ai/ai-sdk-adapter";
import { findPersonAi } from "@/lib/ai/person-ai";
import { markKeyRejected } from "@/lib/ai/stored-key";
import { readChatHistory } from "@/lib/agent/conversation/chat-history";
import { runStoredTurn } from "@/lib/agent/conversation/stored-turn";
import { undoTurn } from "@/lib/agent/conversation/undo-turn";
import { limitedSearch } from "@/lib/agent/tools/market-tools";
import { serverToolStores } from "@/lib/agent/tools/server-tool-stores";
import type { AgentRouteDeps } from "./agent-route";
import { HISTORY_SIZE } from "./chat-view";
import type { UndoAnswer } from "./undo-route";

// The real world of the routes of the agent: the person's AI (their own key first, the app's
// for a premium plan), the tools over their own client, and the conversation in the database.
// The tests of the routes give them stand-ins instead.

export function agentRouteDeps(): AgentRouteDeps {
  return {
    withinLimit: (server, userId) => withinLimit(server, "chat_turn", userId),
    runTurn(clients, input) {
      const { userId, role } = input.person;
      const stores = serverToolStores(clients.person, () => clients.server);
      return runStoredTurn(
        {
          clients,
          llm: createAiSdkAdapter(),
          // The policies of every table apply to what the tools read and write.
          ...stores,
          // Paid with the app's key, whoever pays the AI: a day's of each person.
          search: limitedSearch(stores.search, () => withinLimit(clients.server, "web_search", userId)),
          findAi: () => findPersonAi(clients, { userId, role }),
          markKeyRejected: (own) => markKeyRejected(clients, userId, own),
        },
        input,
      );
    },
    readHistory: (person, userId) => readChatHistory(person, userId, HISTORY_SIZE),
  };
}

export const undoAnswer: UndoAnswer = (person, messageId) => undoTurn(person, messageId);
