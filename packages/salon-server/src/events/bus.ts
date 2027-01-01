import { EventEmitter } from "node:events";

export class EventBus {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(0);
  }

  emit(event: string, payload: unknown) {
    this.emitter.emit(event, payload);
  }

  on(event: string, listener: (payload: unknown) => void) {
    this.emitter.on(event, listener);
    return () => this.emitter.off(event, listener);
  }
}
