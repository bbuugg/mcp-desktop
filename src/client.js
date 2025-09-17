import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { WebSocketClientTransport } from "@modelcontextprotocol/sdk/client/websocket.js";
import readline from "readline/promises";

import {
  AnthropicProvider,
  DoubaoProvider,
  OllamaProvider,
} from "./providers/index.js";

// 连接类型枚举
const ConnectionType = {
  SCRIPT: "script",
  HTTP_STREAM: "http_stream",
  SSE: "sse",
  WEBSOCKET: "websocket",
};

class MCPClient {
  constructor() {
    this.mcp = new Client({ name: "mcp-client-cli", version: "1.0.0" });
    this.transport = null;
    this.tools = [];
    this.providers = new Map();
    this.currentProvider = null;
    this.rl = null;

    // 初始化提供商
    this.initializeProviders();
  }

  initializeProviders() {
    try {
      this.providers.set("anthropic", new AnthropicProvider());
    } catch (e) {
      console.log("Anthropic provider 初始化失败:", e);
    }

    try {
      this.providers.set("ollama", new OllamaProvider());
    } catch (e) {
      console.log("Ollama provider 初始化失败:", e);
    }

    try {
      this.providers.set("doubao", new DoubaoProvider());
    } catch (e) {
      console.log("豆包 provider 初始化失败:", e);
    }

    // 设置默认提供商
    const defaultProvider = "doubao";
    this.currentProvider =
      this.providers.get(defaultProvider) ||
      this.providers.values().next().value;

    if (!this.currentProvider) {
      throw new Error("没有可用的 AI 提供商");
    }

    console.log(`使用 AI 提供商: ${this.currentProvider.name}`);
  }

  switchProvider(providerName) {
    const provider = this.providers.get(providerName);
    if (provider) {
      this.currentProvider = provider;
      console.log(`切换到 AI 提供商: ${providerName}`);
      
      // 可选：保存到配置文件
      if (typeof configManager !== 'undefined') {
        configManager.setDefaultProvider(providerName);
      }
      
      return true;
    }
    console.log(`未找到提供商: ${providerName}`);
    return false;
  }

  listProviders() {
    return Array.from(this.providers.keys());
  }

  // 连接到服务器
  async connectToServer(config) {
    try {
      let connectionConfig;

      if (typeof config === "string") {
        if (config.startsWith("http://") || config.startsWith("https://")) {
          connectionConfig = { type: ConnectionType.HTTP_STREAM, url: config };
        } else if (config.startsWith("sse://")) {
          const sseUrl = config.replace("sse://", "http://");
          connectionConfig = { type: ConnectionType.SSE, url: sseUrl };
        } else if (config.startsWith("sses://")) {
          const sseUrl = config.replace("sses://", "https://");
          connectionConfig = { type: ConnectionType.SSE, url: sseUrl };
        } else if (config.startsWith("ws://") || config.startsWith("wss://")) {
          connectionConfig = { type: ConnectionType.WEBSOCKET, url: config };
        } else {
          connectionConfig = {
            type: ConnectionType.SCRIPT,
            scriptPath: config,
          };
        }
      } else {
        connectionConfig = config;
      }

      await this.establishConnection(connectionConfig);

      const toolsResult = await this.mcp.listTools();
      this.tools = toolsResult.tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        input_schema: tool.inputSchema,
      }));

      console.log(
        "已连接到服务器，工具包括：",
        this.tools.map(({ name }) => name)
      );
    } catch (e) {
      console.log("无法连接到 MCP 服务器: ", e);
      throw e;
    }
  }

  async establishConnection(config) {
    switch (config.type) {
      case ConnectionType.HTTP_STREAM:
        if (!config.url) throw new Error("HTTP 流式连接需要提供 URL");
        console.log(`连接到 HTTP 流式 MCP 服务器: ${config.url}`);
        this.transport = new StreamableHTTPClientTransport(new URL(config.url));
        break;

      case ConnectionType.SSE:
        if (!config.url) throw new Error("SSE 连接需要提供 URL");
        console.log(`连接到 SSE MCP 服务器: ${config.url}`);
        this.transport = new SSEClientTransport(new URL(config.url));
        break;

      case ConnectionType.WEBSOCKET:
        if (!config.url) throw new Error("WebSocket 连接需要提供 URL");
        console.log(`连接到 WebSocket MCP 服务器: ${config.url}`);
        this.transport = new WebSocketClientTransport(new URL(config.url));
        break;

      case ConnectionType.SCRIPT:
        if (!config.scriptPath) throw new Error("脚本连接需要提供脚本路径");
        console.log(`启动 MCP 服务器脚本: ${config.scriptPath}`);

        const isJs = config.scriptPath.endsWith(".js");
        const isPy = config.scriptPath.endsWith(".py");
        if (!isJs && !isPy) {
          throw new Error("服务器脚本必须是 .js 或 .py 文件");
        }

        const command = isPy
          ? process.platform === "win32"
            ? "python"
            : "python3"
          : process.execPath;

        this.transport = new StdioClientTransport({
          command,
          args: [config.scriptPath],
        });
        break;

      default:
        throw new Error(`不支持的连接类型: ${config.type}`);
    }

    await this.mcp.connect(this.transport);
  }

  // 连接状态检查
  async checkConnection() {
    try {
      await this.mcp.listTools();
      return true;
    } catch (error) {
      console.log("连接检查失败:", error);
      return false;
    }
  }

  // 健康检查方法
  async checkProviderHealth() {
    console.log("\n检查提供商状态:");

    for (const [name, provider] of this.providers) {
      try {
        if (name === "ollama") {
          await this.checkOllamaHealth(provider);
        } else {
          console.log(`${name}: 可用`);
        }
      } catch (error) {
        console.log(`${name}: 不可用 - ${error.message}`);
      }
    }
  }

  async checkOllamaHealth(provider) {
    try {
      const response = await fetch(`${provider.baseUrl}/api/tags`);
      if (response.ok) {
        const data = await response.json();
        console.log(`ollama: 可用，模型数量: ${data.models?.length || 0}`);
      } else {
        console.log("ollama: 服务不可用");
      }
    } catch (error) {
      console.log(`ollama: 连接失败 - ${error.message}`);
    }
  }

  // 查询处理
  async processQuery(query) {
    // 检查当前提供商是否可用
    if (!this.currentProvider) {
      return "错误：没有可用的 AI 提供商，请先配置或切换提供商";
    }

    // 连接检查命令
    if (query === "/connection") {
      const isConnected = await this.checkConnection();
      return `连接状态: ${isConnected ? "已连接" : "未连接"}`;
    }

    // 健康检查命令
    if (query === "/health") {
      await this.checkProviderHealth();
      return "健康检查完成";
    }

    // 切换提供商命令
    if (query.startsWith("/provider ")) {
      const providerName = query.substring(10).trim();
      if (this.switchProvider(providerName)) {
        return `已切换到 ${providerName} 提供商`;
      } else {
        return `切换失败。可用提供商: ${this.listProviders().join(", ")}`;
      }
    }

    if (query === "/providers") {
      return `可用提供商: ${this.listProviders().join(", ")}\n当前提供商: ${
        this.currentProvider.name
      }`;
    }

    const messages = [
      {
        role: "user",
        content: query,
      },
    ];

    try {
      const response = await this.currentProvider.processQuery(
        query,
        messages,
        this.tools
      );

      // 检查是否包含工具调用
      if (response.includes("模型想要调用工具:")) {
        try {
          const toolCallsMatch = response.match(/模型想要调用工具: (.*)/s);
          if (toolCallsMatch) {
            const toolCalls = JSON.parse(toolCallsMatch[1]);

            const shouldExecute = await this.askUserForToolExecution(toolCalls);

            if (shouldExecute) {
              console.log("\n正在执行工具调用...");
              const results = [];

              for (const toolCall of toolCalls) {
                console.log(`执行工具: ${toolCall.function.name}`);
                const result = await this.executeToolCall(toolCall);
                results.push({
                  tool_call_id: toolCall.id || `call_${Date.now()}`,
                  name: toolCall.function.name,
                  content: JSON.stringify(result),
                });
              }

              const messagesWithToolResults = [
                ...messages,
                {
                  role: "assistant",
                  content:
                    response.replace(/模型想要调用工具:.*$/s, "").trim() ||
                    "我需要调用一些工具来帮助回答您的问题。",
                },
                {
                  role: "user",
                  content: `工具执行结果：\n${results
                    .map((r) => `${r.name}: ${r.content}`)
                    .join("\n")}\n\n请基于这些结果给出最终回答。`,
                },
              ];

              console.log("\n正在生成最终回复...");
              const finalResponse = await this.currentProvider.processQuery(
                "请基于工具执行结果生成最终回答",
                messagesWithToolResults,
                []
              );

              return finalResponse;
            } else {
              return "用户取消了工具执行";
            }
          }
        } catch (error) {
          console.error("解析工具调用失败:", error);
          return response;
        }
      }

      return response;
    } catch (error) {
      console.error(`${this.currentProvider.name} 提供商处理失败:`, error);
      return `${this.currentProvider.name} 提供商处理失败: ${error.message}`;
    }
  }

  // 交互式聊天
  async chatLoop() {
    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    try {
      console.log("\nMCP 客户端已启动！");
      console.log("输入你的查询或输入 'quit' 退出。");

      while (true) {
        const message = await this.rl.question("\n查询: ");
        if (message.toLowerCase() === "quit") {
          break;
        }
        const response = await this.processQuery(message);
        console.log("\n" + response);
      }
    } finally {
      if (this.rl) {
        this.rl.close();
        this.rl = null;
      }
    }
  }

  async cleanup() {
    if (this.rl) {
      this.rl.close();
      this.rl = null;
    }
    await this.mcp.close();
  }

  // 执行工具调用
  async executeToolCall(toolCall) {
    try {
      const result = await this.mcp.callTool({
        name: toolCall.function.name,
        arguments: toolCall.function.arguments,
      });
      return result;
    } catch (error) {
      console.error(`工具调用失败 ${toolCall.function.name}:`, error);
      return { error: `工具调用失败: ${error}` };
    }
  }

  // 询问用户是否执行工具
  async askUserForToolExecution(toolCalls) {
    if (!this.rl) {
      throw new Error("Readline interface not initialized");
    }

    console.log("\n模型想要调用以下工具:");
    toolCalls.forEach((tc, index) => {
      console.log(`${index + 1}. ${tc.function.name}`);
      console.log(`   参数: ${JSON.stringify(tc.function.arguments, null, 2)}`);
    });

    const answer = await this.rl.question("\n是否执行这些工具调用? (y/n): ");
    return answer.toLowerCase() === "y" || answer.toLowerCase() === "yes";
  }
}

export { ConnectionType, MCPClient };
