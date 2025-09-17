class MCPDesktopClient {
  constructor() {
    this.messagesDiv = document.getElementById("chatMessages"); // 确保ID匹配
    this.messageInput = document.getElementById("messageInput");
    this.sendBtn = document.getElementById("sendBtn");
    this.stopBtn = document.getElementById("stopBtn");
    this.providerSelect = document.getElementById("providerSelect");
    this.autoExecuteSwitch = document.getElementById("autoExecuteSwitch");
    this.toolConfirmModal = document.getElementById("toolConfirmModal");
    this.executeToolsBtn = document.getElementById("executeToolsBtn");
    this.cancelToolsBtn = document.getElementById("cancelToolsBtn");
    this.toolCallsList = document.getElementById("toolCallsList");
    
    // 流式响应控制
    this.isStreaming = false;
    this.streamController = null;
    
    // 工具相关元素
    this.toolsList = document.getElementById("toolsList");
    this.toolsToggle = document.getElementById("toolsToggle");
    this.toolsCount = document.querySelector(".tools-count");
    this.toolsDropdown = document.getElementById("toolsDropdown");

    this.pendingToolCalls = [];
    this.tools = [];
    this.mcpServers = [];
    this.availableTools = [];
    this.selectedTools = new Set(); // 格式: "serverId:toolName"
    this.allAvailableTools = []; // 所有可用工具的扁平列表

    this.currentStreamingMessage = null;
    this.lastUserMessage = null;
    this.currentProvider = null;

    this.initializeChatControls();

    // 等待 electronAPI 可用后再初始化
    this.initializeWhenReady();

    // 监听MCP服务器重连事件
    window.electronAPI.onMcpServerReconnected?.((data) => {
      this.handleServerReconnected(data);
    });

    // 监听流式数据
    window.electronAPI.onAiStreamChunk((data) => {
      this.handleStreamChunk(data);
    });

    this.resetStreamState();
  }

  initializeChatControls() {
    // 工具下拉框
    const toolsDropdownBtn = document.getElementById("toolsDropdownBtn");
    const toolsDropdownContent = document.getElementById(
      "toolsDropdownContent"
    );

    if (toolsDropdownBtn && toolsDropdownContent) {
      toolsDropdownBtn.addEventListener("click", () => {
        toolsDropdownContent.classList.toggle("show");
      });

      // 点击外部关闭下拉框
      document.addEventListener("click", (e) => {
        if (!e.target.closest(".tools-dropdown")) {
          toolsDropdownContent.classList.remove("show");
        }
      });
    }

    // 工具操作按钮
    document
      .getElementById("selectAllToolsBtn")
      ?.addEventListener("click", () => {
        this.selectAllTools(true);
      });

    document
      .getElementById("clearAllToolsBtn")
      ?.addEventListener("click", () => {
        this.selectAllTools(false);
      });

    document
      .getElementById("refreshToolsBtn")
      ?.addEventListener("click", () => {
        this.refreshAllTools();
      });
  }

  async initializeWhenReady() {
    // 等待 electronAPI 可用
    let retries = 0;
    const maxRetries = 50; // 最多等待5秒

    while (!window.electronAPI && retries < maxRetries) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      retries++;
    }

    if (!window.electronAPI) {
      console.error("electronAPI 未能加载，请检查 preload 脚本");
      this.addMessage("system", "❌ 系统初始化失败，请重启应用");
      return;
    }

    console.log("electronAPI 已加载，开始初始化");

    // 现在可以安全地初始化
    this.setupEventListeners();
    this.checkConnectionStatus();
    this.loadAllAvailableTools();
    await this.loadConfigFromSystem();
    this.setupConfigAutoSave();
  }

  async checkConnectionStatus() {
    if (!this.currentMcpConnection) {
      return;
    }

    try {
      const response = await fetch(`${this.currentMcpConnection}/health`);
      if (!response.ok) {
        this.addMessage("system", "⚠️ MCP服务器连接已断开，请重新连接。");
        this.currentMcpConnection = null;
      }
    } catch (error) {
      this.addMessage("system", "⚠️ 无法连接到MCP服务器，请检查服务器状态。");
      this.currentMcpConnection = null;
    }
  }

  setupEventListeners() {
    // 发送消息
    this.sendBtn?.addEventListener("click", () => this.sendMessage());
    this.messageInput?.addEventListener("keypress", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        this.sendMessage();
      }
    });

    // 停止按钮
    this.stopBtn?.addEventListener("click", () => this.stopStreaming());

    // 窗口控制 - 修复事件监听器
    document.getElementById("minimizeBtn")?.addEventListener("click", () => {
      window.electronAPI.minimizeWindow();
    });

    document.getElementById("maximizeBtn")?.addEventListener("click", () => {
      window.electronAPI.maximizeWindow();
    });

    document.getElementById("closeBtn")?.addEventListener("click", () => {
      window.electronAPI.closeWindow();
    });

    // 设置按钮 - 确保正确绑定
    const settingsBtn = document.getElementById("settingsBtn");
    if (settingsBtn) {
      settingsBtn.addEventListener("click", () => {
        console.log("设置按钮被点击");
        this.openSettingsModal();
      });
    }

    // 设置弹窗关闭按钮
    const closeBtn = document.querySelector(".close-btn");
    if (closeBtn) {
      closeBtn.addEventListener("click", () => {
        this.closeSettingsModal();
      });
    }

    // 标签页切换
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tabName = btn.dataset.tab;
        this.switchTab(tabName);
      });
    });

    // 工具选择器
    this.toolsToggle?.addEventListener("click", () => {
      this.toolsDropdown?.classList.toggle("show");
    });

    // 全选/清空工具
    document.getElementById("selectAllTools")?.addEventListener("click", () => {
      this.selectAllTools(true);
    });

    document.getElementById("clearAllTools")?.addEventListener("click", () => {
      this.selectAllTools(false);
    });

    // 工具刷新按钮
    this.toolsRefreshBtn = document.getElementById("toolsRefreshBtn");
    if (this.toolsRefreshBtn) {
      this.toolsRefreshBtn.addEventListener("click", () => this.refreshTools());
    }

    // 添加服务器
    const addServerBtn = document.getElementById("addServerBtn");
    if (addServerBtn) {
      addServerBtn.addEventListener("click", () => {
        this.addServer();
      });
    }

    // 保存模型配置
    const saveModelsBtn = document.getElementById("saveModelsBtn");
    if (saveModelsBtn) {
      saveModelsBtn.addEventListener("click", () => {
        this.saveModelConfigs();
      });
    }

    // 工具确认弹窗
    this.executeToolsBtn?.addEventListener("click", () => this.executeTools());
    this.cancelToolsBtn?.addEventListener("click", () => this.cancelTools());

    // 点击弹窗外部关闭
    this.toolConfirmModal?.addEventListener("click", (e) => {
      if (e.target === this.toolConfirmModal) {
        this.cancelTools();
      }
    });

    // 点击外部关闭工具下拉菜单
    document.addEventListener("click", (e) => {
      if (
        !this.toolsToggle?.contains(e.target) &&
        !this.toolsDropdown?.contains(e.target)
      ) {
        this.toolsDropdown?.classList.remove("show");
      }
    });

    // 点击设置弹窗外部关闭
    const settingsModal = document.getElementById("settingsModal");
    if (settingsModal) {
      settingsModal.addEventListener("click", (e) => {
        if (e.target === settingsModal) {
          this.closeSettingsModal();
        }
      });
    }

    // 编辑服务器相关
    document
      .getElementById("saveServerEditBtn")
      ?.addEventListener("click", () => {
        this.saveServerEdit();
      });

    document
      .getElementById("cancelServerEditBtn")
      ?.addEventListener("click", () => {
        document.getElementById("editServerModal")?.classList.remove("show");
      });

    // 关闭工具查询模态框
    document
      .getElementById("closeServerToolsBtn")
      ?.addEventListener("click", () => {
        document.getElementById("serverToolsModal")?.classList.remove("show");
      });

    // 点击模态框外部关闭
    document
      .getElementById("editServerModal")
      ?.addEventListener("click", (e) => {
        if (e.target === document.getElementById("editServerModal")) {
          document.getElementById("editServerModal")?.classList.remove("show");
        }
      });

    document
      .getElementById("serverToolsModal")
      ?.addEventListener("click", (e) => {
        if (e.target === document.getElementById("serverToolsModal")) {
          document.getElementById("serverToolsModal")?.classList.remove("show");
        }
      });
  }

  async loadAllAvailableTools() {
    console.log("加载所有可用工具...");
    this.allAvailableTools = [];

    // 获取所有启用的MCP服务器
    const enabledServers = this.mcpServers.filter((server) => server.enabled);
    console.log("启用的服务器:", enabledServers);

    if (enabledServers.length === 0) {
      console.log("没有启用的MCP服务器");
      this.renderAllToolsDropdown();
      this.updateSelectedToolsDisplay();
      return;
    }

    // 处理每个服务器的工具
    for (const server of enabledServers) {
      try {
        let serverTools = [];

        if (server.connected && server.tools && server.tools.length > 0) {
          // 使用缓存的工具
          console.log(`使用服务器 ${server.name} 的缓存工具:`, server.tools);
          serverTools = server.tools;
        } else if (server.connected) {
          // 查询工具
          console.log(`查询服务器 ${server.name} 的工具...`);
          const result = await window.electronAPI.mcp.listTools(server.id);
          if (result.success) {
            serverTools = result.tools || [];
            // 更新缓存
            server.tools = serverTools;
          } else {
            console.warn(`服务器 ${server.name} 工具查询失败:`, result.error);
          }
        } else {
          console.log(`服务器 ${server.name} 未连接，跳过`);
          continue;
        }

        // 添加服务器信息到工具
        const toolsWithServer = serverTools.map((tool) => ({
          ...tool,
          serverId: server.id,
          serverName: server.name,
          serverConnected: server.connected,
          toolKey: `${server.id}:${tool.name}`,
        }));

        this.allAvailableTools.push(...toolsWithServer);
        console.log(
          `从服务器 ${server.name} 加载了 ${toolsWithServer.length} 个工具`
        );
      } catch (error) {
        console.error(`加载服务器 ${server.name} 工具失败:`, error);
      }
    }

    console.log(`总共加载了 ${this.allAvailableTools.length} 个工具`);
    this.renderAllToolsDropdown();
    this.updateSelectedToolsDisplay();
  }

  renderAllToolsDropdown() {
    console.log("渲染所有工具下拉框...");
    const toolsListContent = document.getElementById("toolsListContent");
    if (!toolsListContent) {
      console.error("工具列表内容元素未找到");
      return;
    }

    toolsListContent.innerHTML = "";

    if (this.allAvailableTools.length === 0) {
      toolsListContent.innerHTML = `
        <div class="no-tools">
          ${
            this.mcpServers.filter((s) => s.enabled).length === 0
              ? "未配置启用的MCP服务器"
              : "暂无可用工具，请检查服务器连接状态"
          }
        </div>
      `;
      return;
    }

    // 按服务器分组显示工具
    const serverGroups = {};
    this.allAvailableTools.forEach((tool) => {
      if (!serverGroups[tool.serverId]) {
        serverGroups[tool.serverId] = {
          serverName: tool.serverName,
          serverConnected: tool.serverConnected,
          tools: [],
        };
      }
      serverGroups[tool.serverId].tools.push(tool);
    });

    Object.entries(serverGroups).forEach(([serverId, group]) => {
      const serverSection = document.createElement("div");
      serverSection.className = "server-tools-section";

      const serverHeader = document.createElement("div");
      serverHeader.className = "server-tools-header";
      serverHeader.innerHTML = `
        <div class="server-info">
          <span class="server-name">${group.serverName}</span>
          <span class="server-status ${
            group.serverConnected ? "connected" : "disconnected"
          }">
            ${group.serverConnected ? "已连接" : "未连接"}
          </span>
        </div>
        <div class="server-actions">
          <button type="button" class="server-select-all" onclick="client.selectServerTools('${serverId}', true)">全选</button>
          <button type="button" class="server-clear-all" onclick="client.selectServerTools('${serverId}', false)">清空</button>
        </div>
      `;

      const toolsList = document.createElement("div");
      toolsList.className = "server-tools-list";

      group.tools.forEach((tool) => {
        const isSelected = this.selectedTools.has(tool.toolKey);
        const toolItem = document.createElement("div");
        toolItem.className = `tool-dropdown-item ${
          !group.serverConnected ? "disabled" : ""
        }`;

        toolItem.innerHTML = `
          <label class="tool-checkbox-label">
            <div class="tool-info">
              <div class="tool-header">
                <div class="tool-name">${tool.name}</div>
                <input type="checkbox" 
                       ${isSelected ? "checked" : ""} 
                       ${!group.serverConnected ? "disabled" : ""}
                       onchange="client.toggleTool('${
                         tool.toolKey
                       }', this.checked)">
              </div>
              <div class="tool-description">${
                tool.description || "无描述"
              }</div>
            </div>
          </label>
        `;

        toolsList.appendChild(toolItem);
      });

      serverSection.appendChild(serverHeader);
      serverSection.appendChild(toolsList);
      toolsListContent.appendChild(serverSection);
    });

    console.log("所有工具下拉框渲染完成");
  }

  toggleTool(toolKey, checked) {
    console.log("切换工具:", toolKey, checked);
    if (checked) {
      this.selectedTools.add(toolKey);
    } else {
      this.selectedTools.delete(toolKey);
    }
    this.updateSelectedToolsDisplay();
  }

  selectServerTools(serverId, select) {
    console.log("选择服务器工具:", serverId, select);
    const serverTools = this.allAvailableTools.filter(
      (tool) => tool.serverId === serverId
    );

    serverTools.forEach((tool) => {
      if (select) {
        this.selectedTools.add(tool.toolKey);
      } else {
        this.selectedTools.delete(tool.toolKey);
      }
    });

    // 更新复选框状态
    const checkboxes = document.querySelectorAll(
      `input[onchange*="${serverId}:"]`
    );
    checkboxes.forEach((checkbox) => {
      checkbox.checked = select;
    });

    this.updateSelectedToolsDisplay();
  }

  selectAllTools(select) {
    console.log("全选工具:", select);
    if (select) {
      this.allAvailableTools.forEach((tool) => {
        if (tool.serverConnected) {
          this.selectedTools.add(tool.toolKey);
        }
      });
    } else {
      this.selectedTools.clear();
    }

    // 更新所有复选框状态
    const checkboxes = document.querySelectorAll(
      '.tool-checkbox-label input[type="checkbox"]'
    );
    checkboxes.forEach((checkbox) => {
      if (!checkbox.disabled) {
        checkbox.checked = select;
      }
    });

    this.updateSelectedToolsDisplay();
  }

  updateSelectedToolsDisplay() {
    const toolsDropdownText = document.getElementById("toolsDropdownText");

    if (!toolsDropdownText) return;


    // 更新按钮文本
    toolsDropdownText.textContent = `已选择 ${this.selectedTools.size} 个工具`;

    // 创建工具容器
    const toolsContainer = document.createElement("div");
    toolsContainer.className = "selected-tools";

    // 显示选中的工具标签
    const selectedArray = Array.from(this.selectedTools);
    selectedArray.forEach((toolKey) => {
      const tool = this.allAvailableTools.find((t) => t.toolKey === toolKey);
      if (!tool) return;

      const toolTag = document.createElement("div");
      toolTag.className = "selected-tool-tag";
      toolTag.innerHTML = `
        <span class="tool-tag-name">${tool.name}</span>
        <span class="tool-tag-server">${tool.serverName}</span>
        <button class="tool-tag-remove" onclick="client.toggleTool('${toolKey}', false)">×</button>
      `;
      toolsContainer.appendChild(toolTag);
    });
  }

  async refreshAllTools() {
    this.showToast("正在刷新工具列表...", "info");

    // 清除缓存
    this.mcpServers.forEach((server) => {
      if (server.tools) {
        delete server.tools;
      }
    });

    await this.loadAllAvailableTools();
    this.showToast("工具列表已刷新", "success");
  }

  loadServers() {
    const saved = localStorage.getItem("mcpServers");
    return saved
      ? JSON.parse(saved)
      : [
          {
            id: "default",
            name: "默认服务器",
            type: "http",
            url: "http://127.0.0.1:8080",
            connected: true,
          },
        ];
  }

  saveServers() {
    localStorage.setItem("mcpServers", JSON.stringify(this.mcpServers));
  }

  async loadServersList() {
    const serversList = document.getElementById("serversList");
    if (!serversList) {
      console.warn("服务器列表元素未找到，跳过渲染");
      return;
    }

    serversList.innerHTML = "";

    this.mcpServers.forEach((server) => {
      const serverItem = document.createElement("div");
      serverItem.className = "server-item";
      serverItem.innerHTML = `
                <div class="server-info">
                    <h4>${server.name}</h4>
                    <p>类型: ${server.type} | 状态: ${
        server.enabled ? "启用" : "禁用"
      }</p>
                    <p>自动启动: ${server.autoStart ? "是" : "否"}</p>
                    ${server.url ? `<p>地址: ${server.url}</p>` : ""}
                    ${
                      server.command
                        ? `<p>命令: ${server.command} ${(
                            server.args || []
                          ).join(" ")}</p>`
                        : ""
                    }
                </div>
                <div class="server-controls">
                    <button onclick="client.connectToServer('${
                      server.id
                    }')" class="btn ${
        server.connected ? "btn-warning" : "btn-primary"
      }">
                        ${server.connected ? "断开" : "连接"}
                    </button>
                    <button onclick="client.queryServerTools('${
                      server.id
                    }')" class="btn btn-info" ${
        !server.connected ? "disabled" : ""
      }>查询工具</button>
                    <button onclick="client.editServer('${
                      server.id
                    }')" class="btn btn-secondary">编辑</button>
                    <button onclick="client.toggleServerStatus('${
                      server.id
                    }', ${!server.enabled})" 
                            class="btn ${
                              server.enabled ? "btn-warning" : "btn-success"
                            }">
                        ${server.enabled ? "禁用" : "启用"}
                    </button>
                    <button onclick="client.toggleServerAutoStart('${
                      server.id
                    }', ${!server.autoStart})" 
                            class="btn btn-outline">
                        ${server.autoStart ? "关闭自启" : "开启自启"}
                    </button>
                    <button onclick="client.removeServer('${
                      server.id
                    }')" class="btn btn-danger">删除</button>
                </div>
            `;
      serversList.appendChild(serverItem);
    });

    // 加载所有可用工具
    await this.loadAllAvailableTools();
  }

  addServer() {
    const name = document.getElementById("serverName").value.trim();
    const type = document.getElementById("serverType").value;
    const url = document.getElementById("serverUrl").value.trim();

    if (!name || !url) {
      alert("请填写服务器名称和地址");
      return;
    }

    const server = {
      id: Date.now().toString(),
      name,
      type,
      url,
      connected: false,
    };

    this.mcpServers.push(server);
    this.saveServers();
    this.loadServersList();

    // 清空表单
    document.getElementById("serverName").value = "";
    document.getElementById("serverUrl").value = "";

    this.addMessage("system", `已添加服务器: ${name}`);
  }

  async connectServer(serverId) {
    try {
      const server = this.mcpServers.find((s) => s.id === serverId);
      if (!server) return;

      this.showToast(`正在连接 ${server.name}...`, "info");
      const result = await window.electronAPI.mcp.connectServer(server);

      if (result.success) {
        server.tools = result.tools;
        server.connected = true;
        await window.electronAPI.config.updateMcpServer(serverId, {
          connected: true,
          tools: result.tools,
        });

        this.mcpServers = await window.electronAPI.config.getMcpServers();
        this.loadServersList();
        await this.loadAllAvailableTools();

        this.showToast(
          `已连接到 ${server.name}，发现 ${result.tools.length} 个工具`,
          "success"
        );
      } else {
        throw new Error(result.error);
      }
    } catch (error) {
      console.error("连接失败:", error);
      this.showToast(`连接失败: ${error.message}`, "error");

      // 连接失败时移除该服务器的工具
      await this.removeServerTools(serverId);
    }
  }

  async disconnectServer(serverId) {
    try {
      const server = this.mcpServers.find((s) => s.id === serverId);
      if (!server) return;

      const result = await window.electronAPI.mcp.disconnectServer(serverId);

      if (result.success) {
        server.connected = false;
        server.tools = [];

        await window.electronAPI.config.updateMcpServer(serverId, {
          connected: false,
          tools: [],
        });

        // 移除该服务器的工具
        await this.removeServerTools(serverId);

        this.showToast(`已断开服务器: ${server.name}`, "success");
      }
    } catch (error) {
      console.error("断开连接失败:", error);
      this.showToast("断开连接失败", "error");
    }
  }

  removeServer(serverId) {
    if (confirm("确定要删除这个服务器吗？")) {
      this.mcpServers = this.mcpServers.filter((s) => s.id !== serverId);
      this.saveServers();
      this.loadServersList();
      this.showToast("MCP 服务器已删除", "success");
    }
  }

  loadModelConfigs() {
    const configs = JSON.parse(localStorage.getItem("modelConfigs") || "{}");

    document.getElementById("anthropicKey").value = configs.anthropicKey || "";
    document.getElementById("anthropicModel").value =
      configs.anthropicModel || "";
    document.getElementById("ollamaUrl").value = configs.ollamaUrl || "";
    document.getElementById("ollamaModel").value = configs.ollamaModel || "";
    document.getElementById("doubaoKey").value = configs.doubaoKey || "";
    document.getElementById("doubaoUrl").value = configs.doubaoUrl || "";
    document.getElementById("doubaoModel").value = configs.doubaoModel || "";
  }

  saveModelConfigs() {
    const configs = {
      anthropicKey: document.getElementById("anthropicKey").value,
      anthropicModel: document.getElementById("anthropicModel").value,
      ollamaUrl: document.getElementById("ollamaUrl").value,
      ollamaModel: document.getElementById("ollamaModel").value,
      doubaoKey: document.getElementById("doubaoKey").value,
      doubaoUrl: document.getElementById("doubaoUrl").value,
      doubaoModel: document.getElementById("doubaoModel").value,
    };

    localStorage.setItem("modelConfigs", JSON.stringify(configs));
    this.showToast("模型配置已保存", "success");
  }

  async sendMessage() {
    const message = this.messageInput.value.trim();
    if (!message || this.isStreaming) return;

    this.lastUserMessage = message;
    this.messageInput.value = "";
    this.addMessage("user", message);
    
    // 设置流式状态
    this.isStreaming = true;
    this.setLoading(true);
    this.showStopButton(true);

    const currentProvider = this.currentProvider || "doubao";

    try {
      let toolsForAI = [];
      if (this.selectedTools.size > 0) {
        toolsForAI = Array.from(this.selectedTools)
          .map((toolKey) => {
            const tool = this.allAvailableTools.find(
              (t) => t.toolKey === toolKey
            );
            if (tool) {
              return {
                type: "function",
                function: {
                  name: tool.name,
                  description: tool.description,
                  parameters: tool.inputSchema,
                },
              };
            }
          })
          .filter(Boolean);
      }

      // 重置流式状态
      this.resetStreamState();
      
      // 创建流式消息容器
      this.currentStreamingMessage = this.addMessage("assistant", "", true);

      // 调用流式API
      const response = await window.electronAPI.aiChatStream(
        message,
        currentProvider,
        toolsForAI
      );

      if (!response.success) {
        throw new Error(response.error);
      }
    } catch (error) {
      console.error("发送消息失败:", error);
      this.addMessage(
        "assistant",
        `抱歉，发送消息时出现错误: ${error.message}`
      );
      this.stopStreaming();
    }
  }

  stopStreaming() {
    console.log('用户停止流式响应');
    
    this.isStreaming = false;
    this.setLoading(false);
    this.showStopButton(false);
    
    // 如果有正在进行的流式消息，添加停止标记
    if (this.currentStreamingMessage) {
      const contentDiv = this.currentStreamingMessage.querySelector(".message-content");
      const currentContent = contentDiv.textContent || contentDiv.innerHTML;
      contentDiv.innerHTML = this.formatMessage(currentContent + "\n\n*[用户停止了回复]*");
      this.currentStreamingMessage = null;
    }
    
    // 通知主进程停止流式响应
    window.electronAPI.stopAiStream?.();
    
    // 重置状态
    this.resetStreamState();
  }

  resetStreamState() {
    this.streamContent = "";
    this.streamToolCalls = [];
    this.isStreamComplete = false;
    this.isProcessingTools = false;
    this.hasReceivedFirstChunk = false; // 重置首次接收标记
  }

  scrollToBottom() {
    if (this.messagesDiv) {
      this.messagesDiv.scrollTop = this.messagesDiv.scrollHeight;
    }
  }

  handleStreamChunk(data) {
    console.log('收到流式数据:', data);
    
    // 如果用户已停止，忽略后续数据
    if (!this.isStreaming) {
      return;
    }
    
    // 收到第一个数据块时移除加载状态
    if (!this.hasReceivedFirstChunk) {
      this.setLoading(false);
      this.hasReceivedFirstChunk = true;
    }
    
    if (data.done) {
      this.handleStreamComplete();
      return;
    }

    // 处理文本内容
    if (data.content && this.currentStreamingMessage) {
      this.streamContent += data.content;
      const contentDiv = this.currentStreamingMessage.querySelector(".message-content");
      contentDiv.innerHTML = this.formatMessage(this.streamContent);
      this.scrollToBottom();
    }

    // 收集工具调用（不立即处理）
    if (data.toolCalls) {
      this.streamToolCalls.push(...data.toolCalls);
    }
  }

  async handleStreamComplete() {
    console.log('流式完成，内容:', this.streamContent);
    console.log('收集到的工具调用:', this.streamToolCalls);
    
    this.isStreamComplete = true;
    this.currentStreamingMessage = null;
    
    // 完成时重置状态
    this.isStreaming = false;
    this.setLoading(false);
    this.showStopButton(false);

    // 如果有工具调用且未在处理中
    if (this.streamToolCalls.length > 0 && !this.isProcessingTools) {
      // 去重和标准化工具调用
      const uniqueToolCalls = this.normalizeAndDeduplicateToolCalls(this.streamToolCalls);
      
      if (uniqueToolCalls.length > 0) {
        await this.handleToolCalls(
          uniqueToolCalls,
          this.lastUserMessage,
          this.currentProvider
        );
      }
    }
  }

  normalizeAndDeduplicateToolCalls(toolCalls) {
    const seen = new Set();
    const normalized = [];

    for (const tc of toolCalls) {
      // 标准化工具调用格式
      let normalizedCall = null;

      if (tc.function && tc.function.name) {
        normalizedCall = {
          id: tc.id || `call_${Date.now()}_${Math.random()}`,
          function: {
            name: tc.function.name,
            arguments: tc.function.arguments || {},
          },
        };
      } else if (tc.name) {
        normalizedCall = {
          id: tc.id || `call_${Date.now()}_${Math.random()}`,
          function: {
            name: tc.name,
            arguments: tc.arguments || tc.input || {},
          },
        };
      }

      if (normalizedCall) {
        // 创建去重键
        const dedupeKey = `${normalizedCall.function.name}_${JSON.stringify(
          normalizedCall.function.arguments
        )}`;

        if (!seen.has(dedupeKey)) {
          seen.add(dedupeKey);
          normalized.push(normalizedCall);
        }
      }
    }

    console.log("标准化和去重后的工具调用:", normalized);
    return normalized;
  }

  async handleToolCalls(toolCalls, originalMessage, provider) {
    // 防止重复处理
    if (this.isProcessingTools) {
      console.log("工具正在处理中，跳过重复调用");
      return;
    }

    this.isProcessingTools = true;

    try {
      const autoExecute = this.autoExecuteSwitch?.checked || false;

      if (autoExecute) {
        // 自动执行时，直接在当前消息中执行
        await this.executeToolCallsAndGetFinalResponse(
          toolCalls,
          originalMessage,
          provider
        );
      } else {
        // 手动确认时，在当前消息中显示工具选择界面
        this.showToolConfirmation(toolCalls, originalMessage, provider);
      }
    } finally {
      this.isProcessingTools = false;
    }
  }

  showToolConfirmation(toolCalls, originalMessage, provider) {
    // 直接在当前消息中显示工具列表，每个工具右侧有执行/跳过按钮
    let currentMessage = this.currentStreamingMessage;
    if (!currentMessage) {
      currentMessage = this.addMessage("assistant", "", false);
    }

    const messageContent = currentMessage.querySelector('.message-content');
    
    // 创建工具选择容器
    const toolsContainer = this.createToolSelectionContainer(toolCalls);
    messageContent.appendChild(toolsContainer);

    // 存储当前工具调用信息
    this.pendingToolCalls = toolCalls;
    this.currentOriginalMessage = originalMessage;
    this.currentProvider = provider;
    this.currentToolsContainer = toolsContainer;
    
    // 初始化工具选择状态
    this.toolSelectionStates = new Map();
  }

  createToolSelectionContainer(toolCalls) {
    const container = document.createElement("div");
    container.className = "tool-selection-container";
    
    container.innerHTML = `
      <div class="tool-selection-header">
        <span class="tool-icon">🔧</span>
        <strong>模型想要调用以下工具：</strong>
      </div>
      <div class="tool-selection-list">
        ${toolCalls.map((tc, index) => this.createToolSelectionItem(tc, index)).join('')}
      </div>
    `;

    return container;
  }

  createToolSelectionItem(toolCall, index) {
    // 格式化参数显示
    let formattedArgs;
    try {
      const args = typeof toolCall.function.arguments === 'string' 
        ? JSON.parse(toolCall.function.arguments) 
        : toolCall.function.arguments;
      formattedArgs = JSON.stringify(args, null, 2);
    } catch (e) {
      formattedArgs = toolCall.function.arguments || '{}';
    }

    return `
      <div class="tool-selection-item" data-tool-index="${index}">
        <div class="tool-item-content">
          <div class="tool-item-main">
            <div class="tool-item-info">
              <span class="tool-name">${toolCall.function.name}</span>
              <button class="tool-detail-toggle" onclick="client.toggleToolDetail(${index})">
                <span class="toggle-icon">▶</span>
                参数
              </button>
            </div>
            <div class="tool-item-actions">
              <button class="tool-action-btn execute" onclick="client.executeToolDirectly(${index})" title="执行此工具">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                  <polyline points="20,6 9,17 4,12"></polyline>
                </svg>
              </button>
              <button class="tool-action-btn skip" onclick="client.skipToolDirectly(${index})" title="跳过此工具">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                  <line x1="18" y1="6" x2="6" y2="18"></line>
                  <line x1="6" y1="6" x2="18" y2="18"></line>
                </svg>
              </button>
            </div>
          </div>
          <div class="tool-detail-content">
            <div class="tool-args-content">${formattedArgs}</div>
          </div>
        </div>
      </div>
    `;
  }

  toggleToolDetail(index) {
    const item = document.querySelector(`[data-tool-index="${index}"]`);
    if (item) {
      item.classList.toggle('detail-expanded');
    }
  }

  async executeToolDirectly(index) {
    if (!this.pendingToolCalls || !this.pendingToolCalls[index]) return;

    const toolCall = this.pendingToolCalls[index];
    const item = document.querySelector(`[data-tool-index="${index}"]`);
    
    if (!item) return;

    // 标记为执行中
    item.classList.add('executing');
    item.querySelector('.tool-item-actions').innerHTML = `
      <div class="tool-status executing">
        <div class="spinner"></div>
        执行中...
      </div>
    `;

    try {
      // 执行单个工具
      const results = await this.executeToolCalls([toolCall]);
      
      // 更新状态为成功
      item.classList.remove('executing');
      item.classList.add('executed-success');
      item.querySelector('.tool-item-actions').innerHTML = `
        <div class="tool-status success">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="20,6 9,17 4,12"></polyline>
          </svg>
          已执行
        </div>
      `;

      // 在工具项下方显示执行结果
      this.showToolResult(item, results[0]);

      // 检查是否所有工具都已处理
      this.checkAllToolsProcessed();

    } catch (error) {
      // 更新状态为失败
      item.classList.remove('executing');
      item.classList.add('executed-error');
      item.querySelector('.tool-item-actions').innerHTML = `
        <div class="tool-status error">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
          执行失败
        </div>
      `;

      this.showToolResult(item, { success: false, error: error.message });
      this.checkAllToolsProcessed();
    }
  }

  skipToolDirectly(index) {
    const item = document.querySelector(`[data-tool-index="${index}"]`);
    if (!item) return;

    // 标记为已跳过
    item.classList.add('skipped');
    item.querySelector('.tool-item-actions').innerHTML = `
      <div class="tool-status skipped">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <line x1="18" y1="6" x2="6" y2="18"></line>
          <line x1="6" y1="6" x2="18" y2="18"></line>
        </svg>
        已跳过
      </div>
    `;

    this.checkAllToolsProcessed();
  }

  showToolResult(item, result) {
    const resultDiv = document.createElement("div");
    resultDiv.className = "tool-result";
    
    if (result.success) {
      resultDiv.innerHTML = `
        <div class="tool-result-header">执行结果：</div>
        <div class="tool-result-content success">
          <pre>${JSON.stringify(result.result, null, 2)}</pre>
        </div>
      `;
    } else {
      resultDiv.innerHTML = `
        <div class="tool-result-header">执行失败：</div>
        <div class="tool-result-content error">
          ${result.error}
        </div>
      `;
    }

    item.appendChild(resultDiv);
  }

  checkAllToolsProcessed() {
    const allItems = document.querySelectorAll('.tool-selection-item');
    const processedItems = document.querySelectorAll('.tool-selection-item.executed-success, .tool-selection-item.executed-error, .tool-selection-item.skipped');
    
    if (allItems.length === processedItems.length) {
      // 所有工具都已处理，生成最终回复
      setTimeout(() => {
        this.generateFinalResponse();
      }, 1000);
    }
  }

  async generateFinalResponse() {
    if (!this.currentToolsContainer) return;

    // 收集执行成功的工具结果
    const successfulResults = [];
    const executedItems = document.querySelectorAll('.tool-selection-item.executed-success');
    
    executedItems.forEach((item, index) => {
      const toolIndex = parseInt(item.dataset.toolIndex);
      const toolCall = this.pendingToolCalls[toolIndex];
      const resultElement = item.querySelector('.tool-result-content pre');
      
      if (resultElement && toolCall) {
        try {
          const result = JSON.parse(resultElement.textContent);
          successfulResults.push({
            toolName: toolCall.function.name,
            result: result,
            success: true
          });
        } catch (e) {
          // 忽略解析错误
        }
      }
    });

    if (successfulResults.length > 0) {
      // 添加分隔线
      const separator = document.createElement("div");
      separator.className = "response-separator";
      this.currentToolsContainer.parentElement.appendChild(separator);

      // 添加"正在生成回复"状态
      const generatingDiv = document.createElement("div");
      generatingDiv.className = "generating-response";
      generatingDiv.innerHTML = `
        <div class="generating-icon">
          <div class="spinner"></div>
        </div>
        <span>正在基于工具执行结果生成回复...</span>
      `;
      this.currentToolsContainer.parentElement.appendChild(generatingDiv);

      try {
        // 生成最终回复
        const finalResponse = await window.electronAPI.aiChat(
          `原始问题: ${this.currentOriginalMessage}\n\n工具执行结果:\n${successfulResults
            .map(r => `${r.toolName}: ${JSON.stringify(r.result)}`)
            .join("\n")}\n\n请基于这些工具执行结果给出最终回答。`,
          this.currentProvider,
          []
        );

        // 移除生成状态
        generatingDiv.remove();

        if (finalResponse.success) {
          // 添加最终回复
          const responseDiv = document.createElement("div");
          responseDiv.className = "final-response";
          responseDiv.innerHTML = this.formatMessage(finalResponse.response);
          this.currentToolsContainer.parentElement.appendChild(responseDiv);
        } else {
          throw new Error(finalResponse.error);
        }
      } catch (error) {
        generatingDiv.remove();
        const errorDiv = document.createElement("div");
        errorDiv.className = "final-response error";
        errorDiv.textContent = `生成最终回复时出现错误: ${error.message}`;
        this.currentToolsContainer.parentElement.appendChild(errorDiv);
      }
    }

    // 清理临时数据
    this.pendingToolCalls = null;
    this.currentOriginalMessage = null;
    this.currentProvider = null;
    this.currentToolsContainer = null;
  }

  async executeToolCallsAndGetFinalResponse(
    toolCalls,
    originalMessage,
    provider
  ) {
    try {
      console.log("开始执行工具调用:", toolCalls);

      // 在当前消息中添加工具执行容器，而不是创建新消息
      let currentMessage = this.currentStreamingMessage;
      if (!currentMessage) {
        // 如果没有当前流式消息，创建一个新的助手消息
        currentMessage = this.addMessage("assistant", "", false);
      }

      // 在当前消息内容后添加工具执行部分
      const messageContent = currentMessage.querySelector('.message-content');
      const toolExecutionContainer = this.createInlineToolExecutionContainer(toolCalls.length);
      messageContent.appendChild(toolExecutionContainer);

      const results = await this.executeToolCalls(toolCalls, toolExecutionContainer);

      // 更新容器状态为生成回复
      this.updateToolExecutionContainer(toolExecutionContainer, "generating");

      // 生成最终回复并添加到同一个消息中
      if (results.length > 0) {
        const finalResponse = await window.electronAPI.aiChat(
          `原始问题: ${originalMessage}\n\n工具执行结果:\n${results
            .map(
              (r) =>
                `${r.toolName}: ${
                  r.success ? JSON.stringify(r.result) : `错误: ${r.error}`
                }`
            )
            .join("\n")}\n\n请基于这些工具执行结果给出最终回答。`,
          provider,
          []
        );

        // 完成工具执行容器
        this.completeToolExecutionContainer(toolExecutionContainer);

        if (finalResponse.success) {
          // 在同一个消息中添加最终回复
          const finalResponseDiv = document.createElement("div");
          finalResponseDiv.className = "final-response";
          finalResponseDiv.innerHTML = `
            <div class="response-separator"></div>
            <div class="response-content">${this.formatMessage(finalResponse.response)}</div>
          `;
          messageContent.appendChild(finalResponseDiv);
        } else {
          const errorDiv = document.createElement("div");
          errorDiv.className = "final-response error";
          errorDiv.textContent = "抱歉，生成最终回复时出现错误。";
          messageContent.appendChild(errorDiv);
        }
      }
    } catch (error) {
      console.error("工具执行过程出错:", error);
      // 在当前消息中显示错误
      const errorDiv = document.createElement("div");
      errorDiv.className = "tool-error";
      errorDiv.textContent = `工具执行过程出现错误: ${error.message}`;
      
      const currentMessage = this.currentStreamingMessage || this.addMessage("assistant", "", false);
      const messageContent = currentMessage.querySelector('.message-content');
      messageContent.appendChild(errorDiv);
    }
  }

  createInlineToolExecutionContainer(toolCount) {
    const container = document.createElement("div");
    container.className = "inline-tool-execution";
    
    const timestamp = new Date().toLocaleTimeString();
    
    container.innerHTML = `
      <div class="tool-execution-header">
        <div class="tool-execution-summary" onclick="this.parentElement.parentElement.classList.toggle('tool-execution-expanded')">
          <div class="tool-summary-header">
            <span class="toggle-icon">▼</span>
            <strong>🔧 执行 ${toolCount} 个工具调用</strong>
            <span class="tool-status">执行中</span>
          </div>
          <div class="tool-summary-time">${timestamp}</div>
        </div>
      </div>
      
      <div class="tool-execution-details">
        <div class="tool-execution-steps"></div>
      </div>
    `;

    // 默认展开状态
    container.classList.add('tool-execution-expanded');
    
    return container;
  }

  updateToolExecutionContainer(container, status) {
    const statusElement = container.querySelector('.tool-status');
    const headerElement = container.querySelector('.tool-summary-header strong');
    
    if (status === 'generating') {
      statusElement.textContent = '生成回复中';
      statusElement.className = 'tool-status generating';
      headerElement.innerHTML = '🔧 工具执行完成，正在生成回复...';
    }
  }

  completeToolExecutionContainer(container) {
    const statusElement = container.querySelector('.tool-status');
    const headerElement = container.querySelector('.tool-summary-header strong');
    
    statusElement.textContent = '已完成';
    statusElement.className = 'tool-status completed';
    headerElement.innerHTML = '🔧 工具调用已完成';
    
    // 默认收起工具执行详情
    container.classList.remove('tool-execution-expanded');
  }

  async executeToolCalls(toolCalls, container = null) {
    const results = [];
    const stepsContainer = container?.querySelector('.tool-execution-steps');

    for (const toolCall of toolCalls) {
      const toolName = toolCall.function.name;

      try {
        const tool = this.allAvailableTools.find((t) => t.name === toolName);

        if (!tool) {
          throw new Error(`工具 ${toolName} 未找到`);
        }

        // 解析参数 - 确保正确处理参数格式
        let args = toolCall.function.arguments || {};
        
        // 如果参数是字符串，尝试解析为JSON
        if (typeof args === "string") {
          try {
            args = JSON.parse(args);
          } catch (e) {
            console.error("参数解析失败:", args, e);
            // 如果解析失败，尝试作为空对象处理
            args = {};
          }
        }

        // 确保args是对象
        if (typeof args !== "object" || args === null) {
          console.warn("参数不是有效对象，使用空对象:", args);
          args = {};
        }

        console.log(`执行工具 ${toolName}，参数:`, args);
        console.log(`参数类型:`, typeof args);
        console.log(`参数内容:`, JSON.stringify(args, null, 2));

        const result = await this.callTool(tool.serverId, toolName, args);

        results.push({
          toolName: toolName,
          arguments: args,
          result: result,
          success: true,
        });

        // 添加到容器中而不是单独的消息
        if (stepsContainer) {
          this.addToolStepToContainer(stepsContainer, toolName, args, result, true);
        }

      } catch (error) {
        console.error(`工具 ${toolName} 执行失败:`, error);
        
        // 获取原始参数用于错误显示
        let errorArgs = toolCall.function.arguments || {};
        if (typeof errorArgs === "string") {
          try {
            errorArgs = JSON.parse(errorArgs);
          } catch (e) {
            // 保持原始字符串格式用于显示
          }
        }
        
        results.push({
          toolName: toolName,
          arguments: errorArgs,
          error: error.message,
          success: false,
        });

        // 添加到容器中而不是单独的消息
        if (stepsContainer) {
          this.addToolStepToContainer(stepsContainer, toolName, errorArgs, error.message, false);
        }
      }
    }

    return results;
  }

  addToolStepToContainer(container, toolName, args, result, success) {
    const stepDiv = document.createElement("div");
    stepDiv.className = `tool-step ${success ? 'success' : 'error'}`;
    
    const status = success ? '✅' : '❌';
    
    stepDiv.innerHTML = `
      <div class="tool-step-header">
        <span>${status} ${toolName}</span>
      </div>
      
      <div class="tool-detail-section">
        <div class="tool-detail-toggle" onclick="this.parentElement.classList.toggle('expanded')">
          <span class="toggle-icon">▶</span>
          <strong>输入参数</strong>
        </div>
        <div class="tool-detail-content">
          <pre class="json-content">${JSON.stringify(args, null, 2)}</pre>
        </div>
      </div>
      
      <div class="tool-detail-section">
        <div class="tool-detail-toggle" onclick="this.parentElement.classList.toggle('expanded')">
          <span class="toggle-icon">▶</span>
          <strong>${success ? '返回结果' : '错误信息'}</strong>
        </div>
        <div class="tool-detail-content">
          <pre class="json-content">${success ? JSON.stringify(result, null, 2) : result}</pre>
        </div>
      </div>
    `;

    container.appendChild(stepDiv);
  }

  async executeTools() {
    if (!this.pendingToolCalls) return;

    this.hideToolConfirmation();
    
    // 使用当前的流式消息或创建新消息
    await this.executeToolCallsAndGetFinalResponse(
      this.pendingToolCalls,
      this.currentOriginalMessage,
      this.currentProvider
    );

    // 清理临时数据
    this.pendingToolCalls = null;
    this.currentOriginalMessage = null;
    this.currentProvider = null;
  }

  cancelTools() {
    this.hideToolConfirmation();
    this.addMessage("tool-call", "❌ 用户取消了工具执行");

    // 清理临时数据
    this.pendingToolCalls = null;
    this.currentOriginalMessage = null;
    this.currentProvider = null;
  }

  hideToolConfirmation() {
    this.toolConfirmModal?.classList.remove("show");
  }

  addMessage(role, content, isStreaming = false) {
    const messageDiv = document.createElement("div");
    messageDiv.className = `message ${role}`;

    // 添加头像
    const avatarDiv = document.createElement("div");
    avatarDiv.className = "message-avatar";
    
    if (role === "user") {
      avatarDiv.textContent = "👤";
    } else if (role === "assistant") {
      avatarDiv.textContent = "🤖";
    } else if (role === "system") {
      avatarDiv.textContent = "ℹ️";
    } else if (role === "thinking") {
      avatarDiv.textContent = "💭";
    } else if (role === "tool-call") {
      avatarDiv.textContent = "🔧";
    } else if (role === "tool-result") {
      avatarDiv.textContent = "✅";
    } else if (role === "tool-error") {
      avatarDiv.textContent = "❌";
    }

    const contentDiv = document.createElement("div");
    contentDiv.className = "message-content";

    if (isStreaming && role === "assistant") {
      // 流式消息开始时显示光标
      contentDiv.innerHTML = '<span class="typing-cursor">|</span>';
    } else {
      if (role === "thinking") {
        contentDiv.innerHTML = `<div class="thinking-content${isStreaming ? '' : ' complete'}">${this.formatMessage(content)}</div>`;
      } else {
        contentDiv.innerHTML = this.formatMessage(content);
      }
    }

    // 系统消息不需要头像
    if (role !== "system") {
      messageDiv.appendChild(avatarDiv);
    }
    messageDiv.appendChild(contentDiv);
    this.messagesDiv.appendChild(messageDiv);
    this.scrollToBottom();

    return messageDiv;
  }

  formatMessage(content) {
    if (typeof marked !== "undefined") {
      try {
        // 配置marked选项
        marked.setOptions({
          breaks: true,
          gfm: true,
          sanitize: false,
          highlight: function (code, lang) {
            return code; // 简单返回代码，不做语法高亮
          },
        });

        return marked.parse(content);
      } catch (error) {
        console.error("Marked解析失败:", error);
        // 回退到简单解析
        return this.simpleMarkdownParse(content);
      }
    }

    return this.simpleMarkdownParse(content);
  }

  simpleMarkdownParse(content) {
    return content
      .replace(
        /```(\w+)?\n([\s\S]*?)```/g,
        '<pre><code class="language-$1">$2</code></pre>'
      )
      .replace(/`([^`\n]+)`/g, '<code class="inline-code">$1</code>')
      .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
      .replace(/\*(.*?)\*/g, "<em>$1</em>")
      .replace(/### (.*?)(\n|$)/g, "<h3>$1</h3>")
      .replace(/## (.*?)(\n|$)/g, "<h2>$1</h2>")
      .replace(/# (.*?)(\n|$)/g, "<h1>$1</h1>")
      .replace(/\n\n/g, "</p><p>")
      .replace(/\n/g, "<br>")
      .replace(/^(.*)$/, "<p>$1</p>")
      .replace(/<p><\/p>/g, "");
  }

  setLoading(loading) {
    if (!this.messageInput) return;

    this.messageInput.disabled = loading;

    if (!loading && !this.isStreaming) {
      // 只有在不是流式状态时才启用发送按钮
      this.sendBtn.disabled = false;
      // 恢复发送按钮的图标，而不是文本
      this.sendBtn.innerHTML = `
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
          <path d="M2 21l21-9L2 3v7l15 2-15 2v7z"></path>
        </svg>
      `;
      this.sendBtn.classList.remove("loading");
    }
  }

  showStopButton(show) {
    if (this.stopBtn && this.sendBtn) {
      if (show) {
        this.stopBtn.style.display = 'flex';
        this.sendBtn.style.display = 'none';
      } else {
        this.stopBtn.style.display = 'none';
        this.sendBtn.style.display = 'flex';
      }
    }
  }

  // 添加提示方法
  showToast(message, type = "info", duration = 3000) {
    const toastContainer = document.getElementById("toastContainer");
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;

    const icons = {
      success: "✅",
      error: "❌",
      warning: "⚠️",
      info: "ℹ️",
    };

    toast.innerHTML = `
            <div class="toast-content">
                <span class="toast-icon">${icons[type] || icons.info}</span>
                <span class="toast-message">${message}</span>
                <button class="toast-close" onclick="this.parentElement.parentElement.remove()">×</button>
            </div>
        `;

    toastContainer.appendChild(toast);

    // 显示动画
    setTimeout(() => toast.classList.add("show"), 10);

    // 自动关闭
    setTimeout(() => {
      toast.classList.remove("show");
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }

  setupConfigAutoSave() {
    if (!window.electronAPI) {
      console.error("electronAPI 不可用，无法设置自动保存");
      return;
    }

    // 监听提供商选择变化
    this.providerSelect?.addEventListener("change", async (e) => {
      try {
        await window.electronAPI.config.setDefaultProvider(e.target.value);
        this.showToast(`默认提供商已切换为: ${e.target.value}`, "success");
      } catch (error) {
        console.error("切换提供商失败:", error);
        this.showToast("切换提供商失败", "error");
      }
    });

    // 监听模型配置输入变化（防抖保存）
    const configInputs = [
      "anthropicKey",
      "anthropicModel",
      "ollamaUrl",
      "ollamaModel",
      "doubaoKey",
      "doubaoUrl",
      "doubaoModel",
    ];

    configInputs.forEach((inputId) => {
      const input = document.getElementById(inputId);
      if (input) {
        let timeout;
        input.addEventListener("input", () => {
          clearTimeout(timeout);
          timeout = setTimeout(() => {
            this.saveModelConfigsAuto(inputId);
          }, 1000); // 1秒后自动保存
        });
      }
    });
  }

  async saveModelConfigsAuto(changedInputId) {
    if (!window.electronAPI) return;

    try {
      const provider = this.getProviderFromInputId(changedInputId);
      if (provider) {
        const config = this.getProviderConfigFromInputs(provider);
        await window.electronAPI.config.updateProvider(provider, config);
        console.log(`${provider} 配置已自动保存`);
      }
    } catch (error) {
      console.error("自动保存配置失败:", error);
    }
  }

  getProviderFromInputId(inputId) {
    if (inputId.startsWith("anthropic")) return "anthropic";
    if (inputId.startsWith("ollama")) return "ollama";
    if (inputId.startsWith("doubao")) return "doubao";
    return null;
  }

  getProviderConfigFromInputs(provider) {
    switch (provider) {
      case "anthropic":
        return {
          apiKey: document.getElementById("anthropicKey")?.value || "",
          model: document.getElementById("anthropicModel")?.value || "",
        };
      case "ollama":
        return {
          baseUrl: document.getElementById("ollamaUrl")?.value || "",
          model: document.getElementById("ollamaModel")?.value || "",
        };
      case "doubao":
        return {
          apiKey: document.getElementById("doubaoKey")?.value || "",
          baseUrl: document.getElementById("doubaoUrl")?.value || "",
          model: document.getElementById("doubaoModel")?.value || "",
        };
      default:
        return {};
    }
  }

  async loadConfigFromSystem() {
    if (!window.electronAPI) {
      console.error("electronAPI 不可用，无法加载配置");
      this.addMessage("system", "⚠️ 无法加载配置，请检查系统状态");
      return;
    }

    try {
      console.log("开始加载配置...");

      // 加载提供商配置
      const providers = await window.electronAPI.config.getProviders();
      const defaultProvider =
        await window.electronAPI.config.getDefaultProvider();

      console.log("提供商配置:", providers);
      console.log("默认提供商:", defaultProvider);

      // 更新 UI
      if (this.providerSelect) {
        this.providerSelect.value = defaultProvider;
      }

      // 加载 MCP 服务器配置
      const mcpServers = await window.electronAPI.config.getMcpServers();
      this.mcpServers = mcpServers;
      this.loadServersList();

      // 加载模型配置到 UI
      this.loadModelConfigsFromSystem(providers);

      console.log("配置加载完成");
      this.showToast("配置加载完成", "success");
    } catch (error) {
      console.error("加载配置失败:", error);
      this.showToast("配置加载失败：" + error.message, "error");
    }
  }

  loadModelConfigsFromSystem(providers) {
    if (providers.anthropic) {
      const anthropicKey = document.getElementById("anthropicKey");
      const anthropicModel = document.getElementById("anthropicModel");
      if (anthropicKey) anthropicKey.value = providers.anthropic.apiKey || "";
      if (anthropicModel)
        anthropicModel.value = providers.anthropic.model || "";
    }

    if (providers.ollama) {
      const ollamaUrl = document.getElementById("ollamaUrl");
      const ollamaModel = document.getElementById("ollamaModel");
      if (ollamaUrl) ollamaUrl.value = providers.ollama.baseUrl || "";
      if (ollamaModel) ollamaModel.value = providers.ollama.model || "";
    }

    if (providers.doubao) {
      const doubaoKey = document.getElementById("doubaoKey");
      const doubaoUrl = document.getElementById("doubaoUrl");
      const doubaoModel = document.getElementById("doubaoModel");
      if (doubaoKey) doubaoKey.value = providers.doubao.apiKey || "";
      if (doubaoUrl) doubaoUrl.value = providers.doubao.baseUrl || "";
      if (doubaoModel) doubaoModel.value = providers.doubao.model || "";
    }
  }

  async saveModelConfigs() {
    if (!window.electronAPI) {
      this.showToast("系统未就绪，无法保存配置", "error");
      return;
    }

    try {
      // 保存所有提供商配置
      await Promise.all([
        window.electronAPI.config.updateProvider("anthropic", {
          apiKey: document.getElementById("anthropicKey")?.value || "",
          model: document.getElementById("anthropicModel")?.value || "",
        }),
        window.electronAPI.config.updateProvider("ollama", {
          baseUrl: document.getElementById("ollamaUrl")?.value || "",
          model: document.getElementById("ollamaModel")?.value || "",
        }),
        window.electronAPI.config.updateProvider("doubao", {
          apiKey: document.getElementById("doubaoKey")?.value || "",
          baseUrl: document.getElementById("doubaoUrl")?.value || "",
          model: document.getElementById("doubaoModel")?.value || "",
        }),
      ]);

      this.showToast("所有模型配置已保存到 user.json", "success");
    } catch (error) {
      console.error("保存配置失败:", error);
      this.showToast("保存配置失败", "error");
    }
  }

  async addServer() {
    const name = document.getElementById("serverName").value.trim();
    const type = document.getElementById("serverType").value;
    const url = document.getElementById("serverUrl").value.trim();

    if (!name || !url) {
      alert("请填写服务器名称和地址");
      return;
    }

    try {
      const server = {
        name,
        type,
        url: type === "http" ? url : undefined,
        command: type === "script" ? url.split(" ")[0] : undefined,
        args: type === "script" ? url.split(" ").slice(1) : undefined,
        enabled: true,
        autoStart: false,
      };

      const newServer = await window.electronAPI.config.addMcpServer(server);
      this.mcpServers = await window.electronAPI.config.getMcpServers();
      this.loadServersList();

      // 清空表单
      document.getElementById("serverName").value = "";
      document.getElementById("serverUrl").value = "";

      this.showToast("MCP 服务器已添加", "success");
    } catch (error) {
      console.error("添加服务器失败:", error);
      this.showToast("添加服务器失败", "error");
    }
  }

  async removeServer(id) {
    try {
      await window.electronAPI.config.removeMcpServer(id);
      this.mcpServers = await window.electronAPI.config.getMcpServers();
      this.loadServersList();
      this.showToast("MCP 服务器已删除", "success");
    } catch (error) {
      console.error("删除服务器失败:", error);
      this.showToast("删除服务器失败", "error");
    }
  }

  async toggleServerStatus(id, enabled) {
    try {
      await window.electronAPI.config.updateMcpServerStatus(id, enabled);
      this.mcpServers = await window.electronAPI.config.getMcpServers();
      this.loadServersList();
      this.showToast(`服务器状态已${enabled ? "启用" : "禁用"}`, "success");
    } catch (error) {
      console.error("更新服务器状态失败:", error);
      this.showToast("更新服务器状态失败", "error");
    }
  }

  async toggleServerAutoStart(id, autoStart) {
    try {
      await window.electronAPI.config.updateMcpServerAutoStart(id, autoStart);
      this.mcpServers = await window.electronAPI.config.getMcpServers();
      this.loadServersList();
      this.showToast(
        `服务器自动启动已${autoStart ? "开启" : "关闭"}`,
        "success"
      );
    } catch (error) {
      console.error("更新服务器自动启动失败:", error);
      this.showToast("更新服务器自动启动失败", "error");
    }
  }

  async connectToServer(serverId) {
    try {
      const server = this.mcpServers.find((s) => s.id === serverId);
      if (!server) {
        this.showToast("服务器不存在", "error");
        return;
      }

      // 如果已连接，则断开连接
      if (server.connected) {
        await this.disconnectServer(serverId);
        return;
      }

      this.showToast("正在连接服务器...", "info");

      const result = await window.electronAPI.mcp.connectServer({
        id: serverId,
        type: server.type,
        url: server.url,
        command: server.command,
        args: server.args,
      });

      if (result.success) {
        // 更新本地状态
        server.tools = result.tools;
        server.connected = true;

        // 更新配置文件
        await window.electronAPI.config.updateMcpServer(serverId, {
          connected: true,
          tools: result.tools,
        });

        // 重新加载界面
        this.mcpServers = await window.electronAPI.config.getMcpServers();
        this.loadServersList();
        await this.loadAllAvailableTools();

        this.showToast(
          `已连接到 ${server.name}，发现 ${result.tools.length} 个工具`,
          "success"
        );
      } else {
        throw new Error(result.error);
      }
    } catch (error) {
      console.error("连接失败:", error);
      this.showToast(`连接失败: ${error.message}`, "error");
    }
  }

  async disconnectServer(serverId) {
    try {
      const server = this.mcpServers.find((s) => s.id === serverId);
      if (!server) return;

      const result = await window.electronAPI.mcp.disconnectServer(serverId);

      if (result.success) {
        // 更新本地状态
        server.connected = false;
        server.tools = [];

        // 更新配置文件
        await window.electronAPI.config.updateMcpServer(serverId, {
          connected: false,
          tools: [],
        });

        // 重新加载界面
        this.mcpServers = await window.electronAPI.config.getMcpServers();
        this.loadServersList();
        this.loadAllAvailableTools();

        this.showToast(`已断开服务器: ${server.name}`, "success");
      }
    } catch (error) {
      console.error("断开连接失败:", error);
      this.showToast("断开连接失败", "error");
    }
  }

  async queryServerTools(serverId) {
    try {
      const server = this.mcpServers.find((s) => s.id === serverId);
      if (!server || !server.connected) {
        this.showToast("服务器未连接", "error");
        return;
      }

      this.showToast("正在查询工具列表...", "info");

      // 通过主进程查询工具
      const result = await window.electronAPI.mcp.listTools(serverId);

      if (result.success) {
        this.showServerToolsModal(server.name, result.tools || []);
      } else {
        throw new Error(result.error);
      }
    } catch (error) {
      console.error("查询工具失败:", error);
      this.showToast(`查询失败: ${error.message}`, "error");
    }
  }

  showServerToolsModal(serverName, tools) {
    const modal = document.getElementById("serverToolsModal");
    const serverNameEl = document.getElementById("serverToolsName");
    const toolsList = document.getElementById("serverToolsList");

    if (!modal || !serverNameEl || !toolsList) {
      console.warn("工具查询模态框元素未找到");
      return;
    }

    serverNameEl.textContent = serverName;
    toolsList.innerHTML = "";

    if (tools.length === 0) {
      toolsList.innerHTML = '<p class="no-tools">该服务器没有可用工具</p>';
    } else {
      tools.forEach((tool) => {
        const toolItem = document.createElement("div");
        toolItem.className = "tool-detail-item";
        toolItem.innerHTML = `
                    <div class="tool-detail-header">
                        <h4>${tool.name}</h4>
                        <span class="tool-type">工具</span>
                    </div>
                    <p class="tool-description">${
                      tool.description || "无描述"
                    }</p>
                    ${
                      tool.inputSchema
                        ? `
                        <details class="tool-schema">
                            <summary>参数结构</summary>
                            <pre>${JSON.stringify(
                              tool.inputSchema,
                              null,
                              2
                            )}</pre>
                        </details>
                    `
                        : ""
                    }
                `;
        toolsList.appendChild(toolItem);
      });
    }

    modal.classList.add("show");
  }

  editServer(serverId) {
    const server = this.mcpServers.find((s) => s.id === serverId);
    if (!server) {
      this.showToast("服务器不存在", "error");
      return;
    }

    // 填充编辑表单
    document.getElementById("editServerId").value = server.id;
    document.getElementById("editServerName").value = server.name;
    document.getElementById("editServerType").value = server.type;

    if (server.type === "http") {
      document.getElementById("editServerUrl").value = server.url || "";
    } else {
      const command = server.command || "";
      const args = (server.args || []).join(" ");
      document.getElementById("editServerUrl").value =
        `${command} ${args}`.trim();
    }

    document.getElementById("editServerPort").value = server.port || "";
    document.getElementById("editServerEnabled").checked =
      server.enabled !== false;
    document.getElementById("editServerAutoStart").checked =
      server.autoStart !== false;

    // 显示编辑模态框
    document.getElementById("editServerModal").classList.add("show");
  }

  async saveServerEdit() {
    const id = document.getElementById("editServerId").value;
    const name = document.getElementById("editServerName").value.trim();
    const type = document.getElementById("editServerType").value;
    const url = document.getElementById("editServerUrl").value.trim();
    const port = document.getElementById("editServerPort").value;
    const enabled = document.getElementById("editServerEnabled").checked;
    const autoStart = document.getElementById("editServerAutoStart").checked;

    if (!name || !url) {
      this.showToast("请填写服务器名称和地址", "error");
      return;
    }

    try {
      const updates = {
        name,
        type,
        enabled,
        autoStart,
        port: port ? parseInt(port) : undefined,
      };

      if (type === "http") {
        updates.url = url;
      } else {
        const parts = url.split(" ");
        updates.command = parts[0];
        updates.args = parts.slice(1);
      }

      await window.electronAPI.config.updateMcpServer(id, updates);
      this.mcpServers = await window.electronAPI.config.getMcpServers();
      this.loadServersList();

      document.getElementById("editServerModal").classList.remove("show");
      this.showToast("服务器配置已更新", "success");
    } catch (error) {
      console.error("更新服务器失败:", error);
      this.showToast("更新服务器失败", "error");
    }
  }

  async refreshAllTools() {
    this.showToast("正在刷新工具列表...", "info");

    // 清除缓存
    this.mcpServers.forEach((server) => {
      if (server.tools) {
        delete server.tools;
      }
    });

    await this.loadAllAvailableTools();
    this.showToast("工具列表已刷新", "success");
  }

  async callTool(serverId, toolName, args) {
    try {
      console.log(`调用工具 API: serverId=${serverId}, toolName=${toolName}`);
      console.log(`传递的参数:`, args);
      console.log(`参数类型:`, typeof args);
      
      const result = await window.electronAPI.mcp.callTool({
        serverId,
        toolName,
        arguments: args, // 确保参数正确传递
      });

      console.log(`工具调用结果:`, result);

      if (result.success) {
        return result.result;
      } else {
        throw new Error(result.error);
      }
    } catch (error) {
      console.error("工具调用失败:", error);
      console.error("调用参数:", { serverId, toolName, args });
      throw error;
    }
  }

  openSettingsModal() {
    const settingsModal = document.getElementById("settingsModal");
    if (settingsModal) {
      // 加载最新的服务器列表和模型配置
      this.loadServersList();
      this.loadModelConfigsFromSystem();

      settingsModal.classList.add("show");
      console.log("设置弹窗已打开");
    } else {
      console.error("设置弹窗元素未找到");
    }
  }

  closeSettingsModal() {
    const settingsModal = document.getElementById("settingsModal");
    if (settingsModal) {
      settingsModal.classList.remove("show");
      console.log("设置弹窗已关闭");
    }
  }

  switchTab(tabName) {
    console.log("切换到标签页:", tabName);

    // 移除所有活动状态
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.classList.remove("active");
    });
    document.querySelectorAll(".tab-content").forEach((content) => {
      content.classList.remove("active");
    });

    // 激活选中的标签页
    const activeBtn = document.querySelector(`[data-tab="${tabName}"]`);
    const activeContent = document.getElementById(`${tabName}Tab`);

    if (activeBtn) activeBtn.classList.add("active");
    if (activeContent) activeContent.classList.add("active");

    // 如果切换到服务器标签页，刷新服务器列表
    if (tabName === "servers") {
      this.loadServersList();
    }
    // 如果切换到模型标签页，加载模型配置
    else if (tabName === "models") {
      this.loadModelConfigsFromSystem();
    }
  }

  async loadModelConfigsFromSystem() {
    if (!window.electronAPI) {
      console.warn("electronAPI 不可用，无法加载模型配置");
      return;
    }

    try {
      const providers = await window.electronAPI.config.getProviders();
      console.log("加载模型配置:", providers);

      // 加载 Anthropic 配置
      if (providers.anthropic) {
        const anthropicKey = document.getElementById("anthropicKey");
        const anthropicModel = document.getElementById("anthropicModel");
        if (anthropicKey) anthropicKey.value = providers.anthropic.apiKey || "";
        if (anthropicModel)
          anthropicModel.value = providers.anthropic.model || "";
      }

      // 加载 Ollama 配置
      if (providers.ollama) {
        const ollamaUrl = document.getElementById("ollamaUrl");
        const ollamaModel = document.getElementById("ollamaModel");
        if (ollamaUrl) ollamaUrl.value = providers.ollama.baseUrl || "";
        if (ollamaModel) ollamaModel.value = providers.ollama.model || "";
      }

      // 加载豆包配置
      if (providers.doubao) {
        const doubaoKey = document.getElementById("doubaoKey");
        const doubaoUrl = document.getElementById("doubaoUrl");
        const doubaoModel = document.getElementById("doubaoModel");
        if (doubaoKey) doubaoKey.value = providers.doubao.apiKey || "";
        if (doubaoUrl) doubaoUrl.value = providers.doubao.baseUrl || "";
        if (doubaoModel) doubaoModel.value = providers.doubao.model || "";
      }
    } catch (error) {
      console.error("加载模型配置失败:", error);
      this.showToast("加载模型配置失败", "error");
    }
  }

  // 移除服务器工具
  async removeServerTools(serverId) {
    const server = this.mcpServers.find((s) => s.id === serverId);
    if (!server) return;

    // 从选中的工具中移除该服务器的工具
    const serverToolKeys =
      server.tools?.map((tool) => `${serverId}:${tool.name}`) || [];
    serverToolKeys.forEach((toolKey) => {
      this.selectedTools.delete(toolKey);
    });

    // 重新加载界面
    this.mcpServers = await window.electronAPI.config.getMcpServers();
    this.loadServersList();
    this.loadAllAvailableTools();
    this.updateSelectedToolsDisplay();
  }

  // 处理服务器重连
  handleServerReconnected(data) {
    const { serverId, tools } = data;
    const server = this.mcpServers.find((s) => s.id === serverId);

    if (server) {
      server.connected = true;
      server.tools = tools;

      this.loadServersList();
      this.loadAllAvailableTools();
      this.showToast(`服务器 ${server.name} 已自动重连`, "success");
    }
  }
}

// 等待 DOM 加载完成后创建实例
document.addEventListener("DOMContentLoaded", () => {
  console.log("DOM 加载完成，创建 MCPDesktopClient 实例");
  window.client = new MCPDesktopClient();
});

// 页面卸载时清理
window.addEventListener("beforeunload", () => {
  if (window.client) {
    window.client.cleanup();
  }
});
