import { AnthropicProvider } from './anthropic.js';
import { OllamaProvider } from './ollama.js';
import { DoubaoProvider } from './doubao.js';

export class AIProviderManager {
  constructor(configManager) {
    this.configManager = configManager;
    this.providers = new Map();
    this.initializeProviders();
  }

  initializeProviders() {
    const providersConfig = this.configManager.getProviders();
    
    if (providersConfig.anthropic?.enabled) {
      this.providers.set('anthropic', new AnthropicProvider(providersConfig.anthropic));
    }
    
    if (providersConfig.ollama?.enabled) {
      this.providers.set('ollama', new OllamaProvider(providersConfig.ollama));
    }
    
    if (providersConfig.doubao?.enabled) {
      this.providers.set('doubao', new DoubaoProvider(providersConfig.doubao));
    }
  }

  async chat(providerName, message) {
    const provider = this.providers.get(providerName);
    if (!provider) {
      throw new Error(`提供商 ${providerName} 不可用`);
    }

    const messages = [{ role: 'user', content: message }];
    return await provider.processQuery(message, messages, []);
  }

  getAvailableProviders() {
    return Array.from(this.providers.keys());
  }
}
