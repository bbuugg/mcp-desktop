export default {
  app: {
    name: "MCP Desktop",
    version: "1.0.0",
    window: {
      width: 1200,
      height: 800,
      minWidth: 800,
      minHeight: 600,
      backgroundColor: "#667eea",
    },
  },
  mcpServers: [],
  providers: {
    default: "doubao",
    anthropic: {
      name: "Anthropic",
      apiKey: "",
      model: "claude-3-5-sonnet-20241022",
      baseUrl: "https://api.anthropic.com",
      maxTokens: 4096,
      enabled: true,
    },
    ollama: {
      name: "Ollama",
      baseUrl: "http://localhost:11434",
      model: "qwen2.5:3b",
      enabled: true,
      healthCheck: "/api/tags",
    },
    doubao: {
      name: "豆包",
      apiKey: "",
      baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
      model: "doubao-seed-1-6-250615",
      enabled: true,
    },
  },
  ui: {
    autoExecuteTools: true,
    theme: "dark",
    language: "zh-CN",
  },
  logging: {
    level: "info",
    file: "logs/app.log",
  },
};
