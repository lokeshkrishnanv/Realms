/**
 * Web Worker that runs the REALMS AI off the main thread so the interface
 * stays responsive while it thinks.
 */
import { SearchEngine, assessDrawOffer, getAIConfig } from '../engine/ai';
import { Position } from '../engine/gameState';
import type { AIWorkerRequest, AIWorkerResponse } from '../ai/protocol';

const engine = new SearchEngine(20);

interface WorkerScope {
  postMessage(message: AIWorkerResponse): void;
  onmessage: ((event: MessageEvent<AIWorkerRequest>) => void) | null;
}
const scope = self as unknown as WorkerScope;

scope.onmessage = (event: MessageEvent<AIWorkerRequest>) => {
  const msg = event.data;
  try {
    switch (msg.type) {
      case 'reset':
        engine.reset();
        break;
      case 'search': {
        const position = Position.deserialize(msg.position);
        const config = getAIConfig(msg.difficulty, msg.overrides);
        let lastPost = 0;
        const result = engine.search(position, config, (progress) => {
          const t = performance.now();
          if (t - lastPost > 60) {
            lastPost = t;
            scope.postMessage({ type: 'progress', id: msg.id, progress });
          }
        });
        scope.postMessage({ type: 'result', id: msg.id, result });
        break;
      }
      case 'draw-offer': {
        const position = Position.deserialize(msg.position);
        const decision = assessDrawOffer(position, msg.aiPlayer, msg.difficulty, engine);
        scope.postMessage({ type: 'draw-decision', id: msg.id, decision });
        break;
      }
    }
  } catch (err) {
    const id = 'id' in msg ? msg.id : -1;
    scope.postMessage({ type: 'error', id, message: err instanceof Error ? err.message : String(err) });
  }
};
