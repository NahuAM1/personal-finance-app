import type { JsonValue } from "./chat-message";

/**
 * Data for the model, with its name. People and models write it, so it is JSON without
 * the characters that could close the block. It ends in an empty line: some providers
 * join the texts of a message as they are.
 */
export function dataBlock(name: string, data: JsonValue): string {
  const json = JSON.stringify(data).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e");
  return `<${name}>\n${json}\n</${name}>\n\n`;
}
