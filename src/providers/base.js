export class AIProvider {
  constructor() {
    this.name = "base";
  }

  async processQuery(query, messages, tools = []) {
    throw new Error("processQuery method must be implemented by subclass");
  }

  getName() {
    return this.name;
  }
}
