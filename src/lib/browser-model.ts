type Session = { prompt: (input: string) => Promise<string>; destroy?: () => void };

type LanguageModelApi = {
  availability?: () => Promise<string>;
  create?: (options?: unknown) => Promise<Session>;
};

export async function completeInBrowser(prompt: string): Promise<string> {
  const session = await openSession();
  if (!session) throw new Error("This browser has no local model. The fair copy above does not need one.");
  try {
    return (await session.prompt(prompt)).slice(0, 32_000);
  } finally {
    session.destroy?.();
  }
}

export async function browserModelAvailable(): Promise<boolean> {
  const root = globalThis as {
    LanguageModel?: { availability?: () => Promise<string>; create?: unknown };
    ai?: { languageModel?: { create?: unknown } };
  };
  try {
    if (root.LanguageModel?.availability) {
      const state = await root.LanguageModel.availability();
      return state === "available" || state === "downloadable" || state === "downloading";
    }
    return Boolean(root.LanguageModel?.create || root.ai?.languageModel?.create);
  } catch {
    return false;
  }
}

async function openSession(): Promise<Session | null> {
  const root = globalThis as {
    LanguageModel?: LanguageModelApi;
    ai?: { languageModel?: { create?: () => Promise<Session> } };
  };
  try {
    if (root.LanguageModel?.create) {
      const state = root.LanguageModel.availability ? await root.LanguageModel.availability() : "available";
      if (state === "unavailable") return null;
      return await root.LanguageModel.create({
        expectedInputs: [{ type: "text" }],
        expectedOutputs: [{ type: "text" }],
      });
    }
    if (root.ai?.languageModel?.create) return await root.ai.languageModel.create();
  } catch {
    return null;
  }
  return null;
}
