import Anthropic from "@anthropic-ai/sdk";
import { AIProvider } from "./base.js";

export class AnthropicProvider extends AIProvider {
  constructor(config = {}) {
    super();
    this.name = "anthropic";
    this.client = new Anthropic({
      apiKey: config.apiKey || "",
    });
  }

  async processQuery(query, messages, tools = []) {
    try {
      const response = await this.client.messages.create({
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages,
        tools: tools.length > 0 ? tools : undefined,
      });

      // 检查是否有工具调用
      const toolUses = response.content.filter((c) => c.type === "tool_use");

      if (toolUses.length > 0) {
        const toolCalls = toolUses.map((tu) => ({
          id: tu.id,
          function: {
            name: tu.name,
            arguments: tu.input,
          },
        }));

        return `${
          response.content.find((c) => c.type === "text")?.text || ""
        }\n\n模型想要调用工具: ${JSON.stringify(toolCalls)}`;
      }

      return response.content.find((c) => c.type === "text")?.text || "";
    } catch (error) {
      throw new Error(`Anthropic API 错误: ${error.message}`);
    }
  }
}
