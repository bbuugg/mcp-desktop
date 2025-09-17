const { contextBridge, ipcRenderer } = require('electron');

// 确保在 DOM 加载前就暴露 API
contextBridge.exposeInMainWorld('electronAPI', {
  // 窗口控制 - 修复函数调用
  minimizeWindow: () => ipcRenderer.invoke('window-minimize'),
  maximizeWindow: () => ipcRenderer.invoke('window-maximize'),
  closeWindow: () => ipcRenderer.invoke('window-close'),

  // 配置管理
  config: {
    get: (path) => ipcRenderer.invoke('config-get', path),
    set: (path, value) => ipcRenderer.invoke('config-set', path, value),
    getProviders: () => ipcRenderer.invoke('config-get-providers'),
    getDefaultProvider: () => ipcRenderer.invoke('config-get-default-provider'),
    setDefaultProvider: (provider) => ipcRenderer.invoke('config-set-default-provider', provider),
    updateProvider: (provider, config) => ipcRenderer.invoke('config-update-provider', provider, config),
    addProvider: (providerId, config) => ipcRenderer.invoke('config-add-provider', providerId, config),
    removeProvider: (providerId) => ipcRenderer.invoke('config-remove-provider', providerId),
    
    // MCP服务器配置
    getMcpServers: () => ipcRenderer.invoke('config-get-mcp-servers'),
    addMcpServer: (server) => ipcRenderer.invoke('config-add-mcp-server', server),
    updateMcpServer: (id, updates) => ipcRenderer.invoke('config-update-mcp-server', id, updates),
    removeMcpServer: (id) => ipcRenderer.invoke('config-remove-mcp-server', id),
    updateMcpServerStatus: (id, enabled) => ipcRenderer.invoke('config-update-mcp-server-status', id, enabled),
    updateMcpServerAutoStart: (id, autoStart) => ipcRenderer.invoke('config-update-mcp-server-autostart', id, autoStart),
    
    // UI配置
    getUiConfig: () => ipcRenderer.invoke('config-get-ui-config'),
    updateUiConfig: (config) => ipcRenderer.invoke('config-update-ui-config', config),
    
    // 配置管理
    resetToDefault: () => ipcRenderer.invoke('config-reset-to-default'),
    export: () => ipcRenderer.invoke('config-export'),
    import: (configJson) => ipcRenderer.invoke('config-import', configJson)
  },

  // AI对话功能
  aiChat: (message, provider, tools) => ipcRenderer.invoke('ai-chat', message, provider, tools),
  aiChatStream: (message, provider, tools) => ipcRenderer.invoke('ai-chat-stream', message, provider, tools),
  stopAiStream: () => ipcRenderer.invoke('ai-stop-stream'),

  // 监听流式数据
  onAiStreamChunk: (callback) => {
    ipcRenderer.on('ai-stream-chunk', (event, data) => callback(data));
  },

  mcp: {
    connectServer: (config) => ipcRenderer.invoke('mcp-connect-server', config),
    disconnectServer: (serverId) => ipcRenderer.invoke('mcp-disconnect-server', serverId),
    listTools: (serverId) => ipcRenderer.invoke('mcp-list-tools', serverId),
    callTool: (params) => ipcRenderer.invoke('mcp-call-tool', params)
  },

  // 添加监听MCP服务器重连事件
  onMcpServerReconnected: (callback) => {
    ipcRenderer.on('mcp-server-reconnected', (event, data) => callback(data));
  }
});

console.log('Preload script loaded, electronAPI exposed');




