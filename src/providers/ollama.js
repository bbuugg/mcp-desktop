import { AIProvider } from "./base.js";

export class OllamaProvider extends AIProvider {
  constructor(config = {}) {
    super();
    this.name = "ollama";
    this.baseUrl = config.baseUrl || "http://localhost:11434";
    this.model = config.model || "qwen2.5:3b";
  }

  async processQuery(query, messages, tools = []) {
    try {
      const response = await fetch(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: this.model,
          messages,
          stream: false,
          tools: tools.length > 0 ? tools : undefined,
        }),
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const data = await response.json();
      
      // 检查是否有工具调用
      if (data.message?.tool_calls?.length > 0) {
        const toolCalls = data.message.tool_calls.map(tc => ({
          id: tc.id || `call_${Date.now()}`,
          function: {
            name: tc.function.name,
            arguments: tc.function.arguments
          }
        }));
        
        return `${data.message.content || ''}\n\n模型想要调用工具: ${JSON.stringify(toolCalls)}`;
      }

      return data.message?.content || '';
    } catch (error) {
      throw new Error(`Ollama API 错误: ${error.message}`);
    }
  }
}
