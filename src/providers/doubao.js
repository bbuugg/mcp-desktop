import { AIProvider } from "./base.js";

export class DoubaoProvider extends AIProvider {
  constructor(config = {}) {
    super();
    this.name = "doubao";
    this.apiKey = config.apiKey || "";
    this.baseUrl = config.baseUrl || "https://ark.cn-beijing.volces.com/api/v3";
    this.model = config.model || "doubao-seed-1-6-250615";
  }

  async processQuery(query, messages, tools = [], stream = false) {
    if (!this.apiKey) {
      throw new Error("豆包 API Key 未配置");
    }
    
    try {
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          messages,
          tools: tools.length > 0 ? tools : undefined,
          tool_choice: tools.length > 0 ? "auto" : undefined,
          stream: stream,
        }),
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      if (stream) {
        return response; // 返回 Response 对象用于流式处理
      }

      // 非流式处理保持原有逻辑
      const data = await response.json();
      const choice = data.choices?.[0];

      if (!choice) {
        throw new Error("没有收到有效的响应");
      }

      // 检查是否有工具调用
      if (choice.message?.tool_calls?.length > 0) {
        const toolCalls = choice.message.tool_calls.map((tc) => ({
          id: tc.id,
          function: {
            name: tc.function.name,
            arguments: JSON.parse(tc.function.arguments),
          },
        }));

        return `${
          choice.message.content || ""
        }\n\n模型想要调用工具: ${JSON.stringify(toolCalls)}`;
      }

      return choice.message?.content || "";
    } catch (error) {
      throw new Error(`豆包 API 错误: ${error.message}`);
    }
  }
}
