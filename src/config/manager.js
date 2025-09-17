import { app } from "electron";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import defaultConfig from "./defaultConfig.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class ConfigManager {
  isDev = false;
  constructor() {
    // 打包后使用用户数据目录，开发时使用项目目录
    this.isDev =
      process.env.NODE_ENV === "development" || process.argv.includes("--dev");

    if (this.isDev) {
      this.configDir = path.join(__dirname, "../../config");
    } else {
      // 打包后使用 Electron 的用户数据目录
      this.configDir = path.join(app.getPath("userData"), "config");
    }

    this.userConfigPath = path.join(this.configDir, "user.json");
    this.config = null;
  }

  async init() {
    try {
      await fs.mkdir(this.configDir, { recursive: true });

      // 打包环境下，如果默认配置不存在，从应用资源复制
      if (!this.isDev) {
        await this.ensureDefaultConfig();
      }

      const userConfigData = await fs.readFile(this.userConfigPath, "utf8");
      let userConfig = JSON.parse(userConfigData);
      this.config = userConfig;
      console.log("已加载用户配置文件");
    } catch (error) {
      console.error("配置初始化失败:", error);
      throw error;
    }
  }

  async saveUserConfig() {
    try {
      await fs.writeFile(
        this.userConfigPath,
        JSON.stringify(this.config, null, 2),
        "utf8"
      );
      console.log("用户配置已保存");
    } catch (error) {
      console.error("保存用户配置失败:", error);
      throw error;
    }
  }

  get(path) {
    return this.getNestedValue(this.config, path);
  }

  async set(path, value) {
    this.setNestedValue(this.config, path, value);
    await this.saveUserConfig(); // 立即保存到用户配置文件
    return value;
  }

  getNestedValue(obj, path) {
    return path.split(".").reduce((current, key) => current?.[key], obj);
  }

  setNestedValue(obj, path, value) {
    const keys = path.split(".");
    const lastKey = keys.pop();
    const target = keys.reduce((current, key) => {
      if (!current[key]) current[key] = {};
      return current[key];
    }, obj);
    target[lastKey] = value;
  }

  // 获取所有提供商配置
  getProviders() {
    return this.get("providers") || {};
  }

  // 获取默认提供商
  getDefaultProvider() {
    return this.get("providers.default") || "doubao";
  }

  // 设置默认提供商
  async setDefaultProvider(provider) {
    await this.set("providers.default", provider);
  }

  // 获取提供商配置
  getProviderConfig(provider) {
    return this.get(`providers.${provider}`) || {};
  }

  // 更新提供商配置 - 自动保存到 user.json
  async updateProviderConfig(provider, config) {
    const currentConfig = this.getProviderConfig(provider);
    const newConfig = { ...currentConfig, ...config };
    await this.set(`providers.${provider}`, newConfig);
    console.log(`提供商 ${provider} 配置已更新并保存`);
    return newConfig;
  }

  // 添加新的提供商
  async addProvider(providerId, config) {
    const newProvider = {
      name: config.name || providerId,
      enabled: config.enabled !== false,
      ...config,
    };
    await this.set(`providers.${providerId}`, newProvider);
    console.log(`新提供商 ${providerId} 已添加`);
    return newProvider;
  }

  // 删除提供商
  async removeProvider(providerId) {
    const providers = this.getProviders();
    if (providers[providerId]) {
      delete providers[providerId];
      await this.set("providers", providers);
      console.log(`提供商 ${providerId} 已删除`);
    }
  }

  // 获取 MCP 服务器列表
  getMcpServers() {
    return this.get("mcpServers") || [];
  }

  // 添加 MCP 服务器 - 自动保存到 user.json
  async addMcpServer(server) {
    const servers = this.getMcpServers();
    const newServer = {
      id: server.id || `server_${Date.now()}`,
      name: server.name,
      type: server.type || "http",
      enabled: server.enabled !== false,
      autoStart: server.autoStart !== false,
      ...server,
    };
    servers.push(newServer);
    await this.set("mcpServers", servers);
    console.log(`MCP 服务器 ${newServer.name} 已添加`);
    return newServer;
  }

  // 更新 MCP 服务器 - 自动保存到 user.json
  async updateMcpServer(id, updates) {
    const servers = this.getMcpServers();
    const index = servers.findIndex((s) => s.id === id);
    if (index !== -1) {
      servers[index] = { ...servers[index], ...updates };
      await this.set("mcpServers", servers);
      console.log(`MCP 服务器 ${id} 已更新`);
      return servers[index];
    }
    return null;
  }

  // 删除 MCP 服务器 - 自动保存到 user.json
  async removeMcpServer(id) {
    const servers = this.getMcpServers();
    const filtered = servers.filter((s) => s.id !== id);
    await this.set("mcpServers", filtered);
    console.log(`MCP 服务器 ${id} 已删除`);
  }

  // 批量更新 MCP 服务器状态
  async updateMcpServerStatus(id, enabled) {
    await this.updateMcpServer(id, { enabled });
  }

  // 批量更新 MCP 服务器自动启动状态
  async updateMcpServerAutoStart(id, autoStart) {
    await this.updateMcpServer(id, { autoStart });
  }

  // 获取启用的 MCP 服务器
  getEnabledMcpServers() {
    return this.getMcpServers().filter((s) => s.enabled);
  }

  // 获取自动启动的 MCP 服务器
  getAutoStartMcpServers() {
    return this.getMcpServers().filter((s) => s.enabled && s.autoStart);
  }

  // 获取默认连接的MCP服务器（如果有的话）
  getDefaultMcpServer() {
    const servers = this.getEnabledMcpServers();
    return servers.length > 0 ? servers[0] : null;
  }

  // 根据ID获取MCP服务器配置
  getMcpServerById(id) {
    const servers = this.getMcpServers();
    return servers.find((s) => s.id === id);
  }

  // 移除HTTP服务器配置相关方法
  // getHttpServerConfig() - 已删除
  // updateHttpServerConfig() - 已删除

  // 获取 UI 配置
  getUiConfig() {
    return this.get("ui") || {};
  }

  // 更新 UI 配置 - 自动保存到 user.json
  async updateUiConfig(config) {
    const currentConfig = this.getUiConfig();
    const newConfig = { ...currentConfig, ...config };
    await this.set("ui", newConfig);
    console.log("UI 配置已更新");
  }

  // 重置配置到默认值
  async resetToDefault() {
    this.config = defaultConfig;
    await this.saveUserConfig();
    console.log("配置已重置为默认值");
  }

  // 导出配置
  exportConfig() {
    return JSON.stringify(this.config, null, 2);
  }

  // 导入配置
  async importConfig(configJson) {
    try {
      const importedConfig = JSON.parse(configJson);
      this.config = importedConfig;
      await this.saveUserConfig();
      console.log("配置导入成功");
      return true;
    } catch (error) {
      console.error("配置导入失败:", error);
      return false;
    }
  }

  async ensureDefaultConfig() {
    try {
      await fs.access(this.userConfigPath);
    } catch {
      // 默认配置不存在，直接创建基础默认配置
      console.log("默认配置文件不存在，创建基础配置");
      await this.createBasicDefaultConfig();
    }
  }

  async createBasicDefaultConfig() {
    await fs.writeFile(
      this.userConfigPath,
      JSON.stringify(defaultConfig, null, 2),
      "utf8"
    );
    console.log("已创建基础默认配置");
  }
}

// 创建单例实例
const configManager = new ConfigManager();

export { ConfigManager, configManager };
