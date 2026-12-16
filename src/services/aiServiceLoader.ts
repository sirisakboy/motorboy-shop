type AIService = typeof import('./aiService').aiService;

let aiServicePromise: Promise<AIService> | null = null;

/** Load the large AI cascade only when a feature actually needs to send an AI request. */
export function loadAIService(): Promise<AIService> {
  if (!aiServicePromise) {
    aiServicePromise = import('./aiService')
      .then(({ aiService }) => aiService)
      .catch((error) => {
        aiServicePromise = null;
        throw error;
      });
  }
  return aiServicePromise;
}
