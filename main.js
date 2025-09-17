process.env.LANG = "zh_CN.UTF-8";
process.env.LC_ALL = "zh_CN.UTF-8";

// Windows 特殊处理
if (process.platform === "win32") {
  process.stdout.setDefaultEncoding("utf8");
  process.stderr.setDefaultEncoding("utf8");
}

import { app, BrowserWindow, ipcMain } from "electron";
import path from "path";
import { spawn } from "child_process";
import fs from "fs";
import { fileURLToPath } from "url";
import { ConfigManager } from "./src/config/manager.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { AIProviderManager } from "./src/providers/index.js";
import { AnthropicProvider } from "./src/providers/anthropic.js";
import { OllamaProvider } from "./src/providers/ollama.js";
import { DoubaoProvider } from "./src/providers/doubao.js";

// 创建日志文件
const logFilePath = path.join(app.getPath("userData"), "app.log");
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow;
let configManager;
let aiProviderManager;
const mcpServers = new Map();
const mcpClients = new Map();

function log(message) {
  const timestamp = new Date().toISOString();
  const logEntry = `[${timestamp}] ${message}\n`;

  fs.appendFile(logFilePath, logEntry, (err) => {
    if (err) console.error("日志写入失败:", err);
  });
}

// 捕获未处理的异常
process.on("uncaughtException", (error) => {
  log(`未捕获的异常: ${error.message}\n${error.stack}`);
  app.quit();
});

process.on("unhandledRejection", (reason, promise) => {
  log(`未处理的Promise拒绝: ${reason}\nPromise: ${promise}`);
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    frame: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, "preload.js"),
    },
  });

  mainWindow.loadFile("renderer/index.html");

  // 开发模式下自动打开开发者工具
  if (process.argv.includes("--dev")) {
    mainWindow.webContents.openDevTools();
  }
}

async function startMcpServers() {
  const servers = configManager.getAutoStartMcpServers();

  if (servers.length === 0) {
    console.log("没有需要自动启动的MCP服务器");
    return;
  }

  for (const serverConfig of servers) {
    try {
      console.log(`启动 MCP 服务器: ${serverConfig.name}`);

      const mcpServer = spawn(serverConfig.command, serverConfig.args, {
        cwd: serverConfig.cwd
          ? path.resolve(__dirname, serverConfig.cwd)
          : __dirname,
        env: { ...process.env, LANG: "zh_CN.UTF-8" },
        stdio: ["pipe", "pipe", "pipe"],
      });

      if (mcpServer.stdout) {
        mcpServer.stdout.setEncoding("utf8");
        mcpServer.stdout.on("data", (data) => {
          console.log(`[${serverConfig.name}] ${data}`);
        });
      }

      if (mcpServer.stderr) {
        mcpServer.stderr.setEncoding("utf8");
        mcpServer.stderr.on("data", (data) => {
          console.error(`[${serverConfig.name}] ${data}`);
        });
      }

      mcpServer.on("close", (code) => {
        console.log(`MCP 服务器 ${serverConfig.name} 退出，代码: ${code}`);
        mcpServers.delete(serverConfig.id);
      });

      mcpServers.set(serverConfig.id, {
        process: mcpServer,
        config: serverConfig,
      });
    } catch (error) {
      console.error(`启动 MCP 服务器 ${serverConfig.name} 失败:`, error);
    }
  }
}

app.whenReady().then(async () => {
  configManager = new ConfigManager();
  await configManager.init();

  // 初始化AI提供商管理器
  aiProviderManager = new AIProviderManager(configManager);

  createWindow();

  // 检查所有MCP服务器连接状态
  await checkAllMcpServersStatus();

  // 启动自动启动的MCP服务器
  await startMcpServers();

  console.log("MCP Desktop 启动完成");
});

app.on("window-all-closed", () => {
  // 关闭所有 MCP 服务器
  for (const [id, server] of mcpServers) {
    server.process.kill();
  }
  app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

// IPC 处理程序
ipcMain.handle("window-minimize", () => {
  mainWindow.minimize();
});

ipcMain.handle("window-maximize", () => {
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
  } else {
    mainWindow.maximize();
  }
});

ipcMain.handle("window-close", () => {
  mainWindow.close();
});

// 基础配置 IPC 处理程序
ipcMain.handle("config-get", (event, path) => {
  return configManager.get(path);
});

ipcMain.handle("config-set", async (event, path, value) => {
  return await configManager.set(path, value);
});

// 提供商配置 IPC 处理程序
ipcMain.handle("config-get-providers", () => {
  return configManager.getProviders();
});

ipcMain.handle("config-get-default-provider", () => {
  return configManager.getDefaultProvider();
});

ipcMain.handle("config-set-default-provider", async (event, provider) => {
  await configManager.setDefaultProvider(provider);
});

ipcMain.handle("config-update-provider", async (event, provider, config) => {
  return await configManager.updateProviderConfig(provider, config);
});

ipcMain.handle("config-add-provider", async (event, providerId, config) => {
  return await configManager.addProvider(providerId, config);
});

ipcMain.handle("config-remove-provider", async (event, providerId) => {
  await configManager.removeProvider(providerId);
});

// MCP 服务器配置 IPC 处理程序
ipcMain.handle("config-get-mcp-servers", () => {
  return configManager.getMcpServers();
});

ipcMain.handle("config-add-mcp-server", async (event, server) => {
  return await configManager.addMcpServer(server);
});

ipcMain.handle("config-update-mcp-server", async (event, id, updates) => {
  return await configManager.updateMcpServer(id, updates);
});

ipcMain.handle("config-remove-mcp-server", async (event, id) => {
  await configManager.removeMcpServer(id);
});

ipcMain.handle(
  "config-update-mcp-server-status",
  async (event, id, enabled) => {
    await configManager.updateMcpServerStatus(id, enabled);
  }
);

ipcMain.handle(
  "config-update-mcp-server-autostart",
  async (event, id, autoStart) => {
    await configManager.updateMcpServerAutoStart(id, autoStart);
  }
);

// UI 配置 IPC 处理程序
ipcMain.handle("config-get-ui-config", () => {
  return configManager.getUiConfig();
});

ipcMain.handle("config-update-ui-config", async (event, config) => {
  await configManager.updateUiConfig(config);
});

// 配置管理 IPC 处理程序
ipcMain.handle("config-reset-to-default", async () => {
  await configManager.resetToDefault();
});

ipcMain.handle("config-export", () => {
  return configManager.exportConfig();
});

ipcMain.handle("config-import", async (event, configJson) => {
  return await configManager.importConfig(configJson);
});

// 添加AI对话功能（支持工具）
ipcMain.handle("ai-chat", async (event, message, provider, tools = []) => {
  try {
    const providers = configManager.getProviders();
    const currentProvider = providers[provider] || providers[providers.default];

    if (!currentProvider || !currentProvider.enabled) {
      throw new Error(`提供商 ${provider} 未配置或未启用`);
    }

    // 根据不同提供商调用相应的API
    const response = await callAIProvider(currentProvider, message, tools);
    return { success: true, ...response };
  } catch (error) {
    console.error("AI对话失败:", error);
    return { success: false, error: error.message };
  }
});

// AI提供商调用函数
async function callAIProvider(providerConfig, message, tools = []) {
  try {
    const messages = [{ role: "user", content: message }];
    // 根据提供商类型调用相应的API
    switch (providerConfig.name) {
      case "Anthropic":
      case "anthropic":
        return await callAnthropicProvider(providerConfig, messages, tools);

      case "Ollama":
      case "ollama":
        return await callOllamaProvider(providerConfig, messages, tools);

      case "豆包":
      case "doubao":
        return await callDoubaoProvider(providerConfig, messages, tools);

      default:
        throw new Error(`不支持的提供商: ${providerConfig.name}`);
    }
  } catch (error) {
    console.error("AI提供商调用失败:", error);
    throw error;
  }
}

async function callAnthropicProvider(config, messages, tools) {
  const provider = new AnthropicProvider(config);

  const response = await provider.processQuery(
    messages[messages.length - 1].content,
    messages,
    tools
  );

  return parseProviderResponse(response);
}

async function callOllamaProvider(config, messages, tools) {
  const provider = new OllamaProvider(config);

  const response = await provider.processQuery(
    messages[messages.length - 1].content,
    messages,
    tools
  );

  return parseProviderResponse(response);
}

async function callDoubaoProvider(config, messages, tools) {
  const provider = new DoubaoProvider(config);
  const response = await provider.processQuery(
    messages[messages.length - 1].content,
    messages,
    tools
  );

  return parseProviderResponse(response);
}

function parseProviderResponse(response) {
  // 检查是否包含工具调用
  if (response.includes("模型想要调用工具:")) {
    const parts = response.split("模型想要调用工具:");
    const textResponse = parts[0].trim();

    try {
      const toolCallsJson = parts[1].trim();
      console.log('解析工具调用JSON:', toolCallsJson); // 调试日志
      
      const toolCalls = JSON.parse(toolCallsJson);
      
      // 确保工具调用格式正确
      const normalizedToolCalls = (Array.isArray(toolCalls) ? toolCalls : [toolCalls])
        .map(tc => {
          // 标准化工具调用格式
          if (tc.function) {
            return tc; // 已经是正确格式
          } else if (tc.name) {
            // 转换为标准格式
            return {
              id: tc.id || `call_${Date.now()}`,
              function: {
                name: tc.name,
                arguments: tc.arguments || tc.input || {}
              }
            };
          } else {
            console.error('无效的工具调用格式:', tc);
            return null;
          }
        })
        .filter(Boolean);

      console.log('标准化后的工具调用:', normalizedToolCalls);

      return {
        response: textResponse || "我需要调用一些工具来帮助回答您的问题。",
        toolCalls: normalizedToolCalls,
      };
    } catch (error) {
      console.error("解析工具调用失败:", error, '原始JSON:', parts[1]);
      return { response: response };
    }
  }

  // 普通文本响应
  return { response: response };
}

// 添加流式AI对话功能
ipcMain.handle("ai-chat-stream", async (event, message, provider, tools = []) => {
  try {
    const providers = configManager.getProviders();
    const currentProvider = providers[provider] || providers[providers.default];

    if (!currentProvider || !currentProvider.enabled) {
      throw new Error(`提供商 ${provider} 未配置或未启用`);
    }

    const messages = [{ role: "user", content: message }];
    
    // 调用流式API
    const response = await callAIProviderStream(currentProvider, messages, tools, event);
    return { success: true };
  } catch (error) {
    console.error("流式AI对话失败:", error);
    return { success: false, error: error.message };
  }
});

// 添加停止流式响应的处理
let currentStreamReader = null;

ipcMain.handle("ai-stop-stream", async () => {
  console.log('收到停止流式响应请求');
  
  if (currentStreamReader) {
    try {
      await currentStreamReader.cancel();
      currentStreamReader = null;
      console.log('流式响应已停止');
      return { success: true };
    } catch (error) {
      console.error('停止流式响应失败:', error);
      return { success: false, error: error.message };
    }
  }
  
  return { success: true };
});

async function callAIProviderStream(providerConfig, messages, tools, event) {
  const provider = new DoubaoProvider(providerConfig);
  const response = await provider.processQuery(
    messages[messages.length - 1].content,
    messages,
    tools,
    true // 启用流式
  );

  const reader = response.body.getReader();
  currentStreamReader = reader; // 保存reader引用
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();

      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const data = line.slice(6);
          if (data === '[DONE]') continue;
          
          try {
            const parsed = JSON.parse(data);
            const delta = parsed.choices?.[0]?.delta;
            
            if (delta?.content) {
              event.sender.send('ai-stream-chunk', {
                content: delta.content,
                done: false
              });
            }
            
            if (delta?.tool_calls) {
              event.sender.send('ai-stream-chunk', {
                toolCalls: delta.tool_calls,
                done: false
              });
            }
          } catch (e) {
            console.error('解析流式数据失败:', e);
          }
        }
      }
    }
    
    event.sender.send('ai-stream-chunk', { done: true });
  } catch (error) {
    if (error.name === 'AbortError') {
      console.log('流式响应被用户取消');
      event.sender.send('ai-stream-chunk', { done: true, cancelled: true });
    } else {
      console.error('流式响应错误:', error);
      event.sender.send('ai-stream-chunk', { done: true, error: error.message });
    }
  } finally {
    currentStreamReader = null;
    reader.releaseLock();
  }
}

// MCP IPC 处理程序
ipcMain.handle("mcp-connect-server", async (event, config) => {
  try {
    const { id, type, url, command, args } = config;
    console.log(`开始连接MCP服务器: ${id}`, { type, url, command, args });

    const client = new Client({ name: "desktop-mcp-client", version: "1.0.0" });
    let transport;

    if (type === "http") {
      console.log(`使用HTTP传输: ${url}`);
      transport = new StreamableHTTPClientTransport(new URL(url));
    } else {
      const isJs = (command || url).endsWith(".js");
      const cmd = isJs
        ? process.execPath
        : process.platform === "win32"
        ? "python"
        : "python3";
      const scriptArgs = args || [command || url];

      console.log(`使用脚本传输: ${cmd} ${scriptArgs.join(" ")}`);
      transport = new StdioClientTransport({
        command: cmd,
        args: scriptArgs,
      });
    }

    // 监听传输事件
    transport.onclose = () => console.log(`传输关闭: ${id}`);
    transport.onerror = (error) => console.error(`传输错误: ${id}`, error);

    console.log(`正在连接传输层: ${id}`);
    await Promise.race([
      client.connect(transport),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("连接超时(10s)")), 10000)
      ),
    ]);

    console.log(`传输层连接成功，正在初始化协议: ${id}`);

    // 测试基本通信
    console.log(`正在发送ping: ${id}`);
    await Promise.race([
      client.ping(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("ping超时(3s)")), 3000)
      ),
    ]);

    console.log(`ping成功，正在查询工具: ${id}`);
    const toolsResult = await Promise.race([
      client.listTools(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("查询工具超时(5s)")), 5000)
      ),
    ]);

    console.log(`查询成功: ${id}, 工具数量: ${toolsResult.tools?.length || 0}`);
    mcpClients.set(id, client);

    return {
      success: true,
      tools: toolsResult.tools || [],
    };
  } catch (error) {
    console.error(`MCP连接失败:`, error.message);
    return {
      success: false,
      error: error.message,
    };
  }
});

ipcMain.handle("mcp-disconnect-server", async (event, serverId) => {
  try {
    const client = mcpClients.get(serverId);
    if (client) {
      await client.close();
      mcpClients.delete(serverId);
    }
    return { success: true };
  } catch (error) {
    console.error("MCP断开连接失败:", error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle("mcp-list-tools", async (event, serverId) => {
  try {
    const client = mcpClients.get(serverId);
    if (!client) {
      throw new Error("服务器未连接");
    }

    const toolsResult = await client.listTools();
    return {
      success: true,
      tools: toolsResult.tools || [],
    };
  } catch (error) {
    console.error("查询工具失败:", error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle(
  "mcp-call-tool",
  async (event, { serverId, toolName, arguments: args }) => {
    try {
      console.log(`收到工具调用请求: serverId=${serverId}, toolName=${toolName}`);
      console.log(`接收到的参数:`, args);
      console.log(`参数类型:`, typeof args);
      
      let client = mcpClients.get(serverId);

      // 如果客户端不存在，尝试重连
      if (!client) {
        console.log(`MCP客户端 ${serverId} 不存在，尝试重连...`);
        const serverConfig = configManager.getMcpServerById(serverId);
        if (serverConfig) {
          const reconnectResult = await reconnectMcpServer(serverConfig);
          if (reconnectResult.success) {
            client = mcpClients.get(serverId);
          } else {
            throw new Error(`重连失败: ${reconnectResult.error}`);
          }
        } else {
          throw new Error("服务器配置不存在");
        }
      }

      // 确保参数是对象格式
      let toolArgs = args || {};
      if (typeof toolArgs === "string") {
        try {
          toolArgs = JSON.parse(toolArgs);
        } catch (e) {
          console.error("参数解析失败，使用空对象:", toolArgs);
          toolArgs = {};
        }
      }

      console.log(`调用工具前的最终参数:`, toolArgs);

      const result = await client.callTool({
        name: toolName,
        arguments: toolArgs,
      });

      console.log(`工具执行结果:`, result);

      return {
        success: true,
        result: result,
      };
    } catch (error) {
      console.error("工具调用失败:", error);
      console.error("详细信息:", { serverId, toolName, args });

      // 如果是连接错误，尝试重连
      if (
        error.message.includes("connection") ||
        error.message.includes("ECONNRESET")
      ) {
        console.log(`检测到连接错误，尝试重连服务器 ${serverId}...`);
        const serverConfig = configManager.getMcpServerById(serverId);
        if (serverConfig) {
          const reconnectResult = await reconnectMcpServer(serverConfig);
          if (reconnectResult.success) {
            // 重连成功，重试工具调用
            try {
              const client = mcpClients.get(serverId);
              
              let toolArgs = args || {};
              if (typeof toolArgs === "string") {
                try {
                  toolArgs = JSON.parse(toolArgs);
                } catch (e) {
                  toolArgs = {};
                }
              }
              
              const result = await client.callTool({
                name: toolName,
                arguments: toolArgs,
              });
              return { success: true, result: result };
            } catch (retryError) {
              console.error("重连后工具调用仍然失败:", retryError);
            }
          }
        }
      }

      return { success: false, error: error.message };
    }
  }
);

// 添加重连函数
async function reconnectMcpServer(serverConfig) {
  try {
    console.log(`重连MCP服务器: ${serverConfig.name}`);

    const client = new Client({ name: "desktop-mcp-client", version: "1.0.0" });
    let transport;

    if (serverConfig.type === "http") {
      transport = new StreamableHTTPClientTransport(new URL(serverConfig.url));
    } else {
      const isJs = (serverConfig.command || serverConfig.url).endsWith(".js");
      const cmd = isJs
        ? process.execPath
        : process.platform === "win32"
        ? "python"
        : "python3";
      const scriptArgs = serverConfig.args || [
        serverConfig.command || serverConfig.url,
      ];

      transport = new StdioClientTransport({
        command: cmd,
        args: scriptArgs,
      });
    }

    await client.connect(transport);
    const toolsResult = await client.listTools();

    mcpClients.set(serverConfig.id, client);

    // 通知渲染进程更新工具列表
    const mainWindow = BrowserWindow.getAllWindows()[0];
    if (mainWindow) {
      mainWindow.webContents.send("mcp-server-reconnected", {
        serverId: serverConfig.id,
        tools: toolsResult.tools || [],
      });
    }

    console.log(`重连成功: ${serverConfig.name}`);
    return { success: true, tools: toolsResult.tools || [] };
  } catch (error) {
    console.error(`重连失败 ${serverConfig.name}:`, error);
    return { success: false, error: error.message };
  }
}

// 检查所有MCP服务器连接状态
async function checkAllMcpServersStatus() {
  console.log("检查所有MCP服务器连接状态...");
  const allServers = configManager.getMcpServers();

  for (const server of allServers) {
    if (server.connected) {
      console.log(`检查服务器连接状态: ${server.name}`);

      try {
        // 尝试连接服务器
        const client = new Client({
          name: "desktop-mcp-client",
          version: "1.0.0",
        });
        let transport;

        if (server.type === "http") {
          transport = new StreamableHTTPClientTransport(new URL(server.url));
        } else {
          const isJs = (server.command || server.url).endsWith(".js");
          const cmd = isJs
            ? process.execPath
            : process.platform === "win32"
            ? "python"
            : "python3";
          const scriptArgs = server.args || [server.command || server.url];

          transport = new StdioClientTransport({
            command: cmd,
            args: scriptArgs,
          });
        }

        // 设置连接超时
        await Promise.race([
          client.connect(transport),
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error("连接超时")), 5000)
          ),
        ]);

        // 测试基本通信
        await Promise.race([
          client.ping(),
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error("ping超时")), 3000)
          ),
        ]);

        // 连接成功，保存客户端
        mcpClients.set(server.id, client);
        console.log(`服务器 ${server.name} 连接正常`);
      } catch (error) {
        console.log(`服务器 ${server.name} 连接失败: ${error.message}`);

        // 清除服务器状态和工具
        await configManager.updateMcpServer(server.id, {
          connected: false,
          tools: [],
        });

        console.log(`已清除服务器 ${server.name} 的连接状态和工具`);
      }
    }
  }

  console.log("MCP服务器状态检查完成");
}
