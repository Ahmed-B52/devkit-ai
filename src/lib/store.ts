import { create } from "zustand";
import type { Contract } from "../../shared/contract";
import { generate, type GeneratedFile } from "../../shared/codegen/emit";
import { lintContract, type Finding } from "../../shared/lint/rules";
import { parseContract, type SourceKind } from "../../shared/parse";
import { HARBOR_FAULTY, HARBOR_OPENAPI, JSON_SCHEMA_SAMPLE, ZOD_SAMPLE } from "../../shared/specimen";

type Specimen = "harbor" | "faulty" | "zod" | "json";

type Desk = {
  source: string;
  kind: SourceKind;
  contract: Contract | null;
  error: string | null;
  findings: Finding[];
  files: GeneratedFile[];
  modelDraft: string | null;
  setSource: (source: string) => void;
  setKind: (kind: SourceKind) => void;
  setModelDraft: (value: string | null) => void;
  reparse: () => Promise<void>;
  load: (which: Specimen) => void;
  loadSaved: (source: string, kind: SourceKind) => void;
};

let timer: ReturnType<typeof setTimeout> | undefined;

export const useDesk = create<Desk>((set, get) => ({
  source: HARBOR_OPENAPI,
  kind: "auto",
  contract: null,
  error: null,
  findings: [],
  files: [],
  modelDraft: null,
  setSource: (source) => {
    set({ source });
    clearTimeout(timer);
    timer = setTimeout(() => void get().reparse(), 160);
  },
  setKind: (kind) => {
    set({ kind });
    void get().reparse();
  },
  setModelDraft: (modelDraft) => set({ modelDraft }),
  loadSaved: (source, kind) => {
    set({ source, kind, modelDraft: null });
    void get().reparse();
  },
  load: (which) => {
    const source = which === "faulty" ? HARBOR_FAULTY : which === "zod" ? ZOD_SAMPLE : which === "json" ? JSON_SCHEMA_SAMPLE : HARBOR_OPENAPI;
    const kind: SourceKind = which === "zod" ? "zod" : which === "json" ? "json-schema" : "openapi";
    set({ source, kind, modelDraft: null });
    void get().reparse();
  },
  reparse: async () => {
    try {
      const contract = await parseContract(get().source, get().kind);
      set({
        contract,
        error: null,
        findings: lintContract(contract),
        files: generate(contract),
      });
    } catch (error) {
      set({
        contract: null,
        error: error instanceof Error ? error.message : "Could not read the contract.",
        findings: [],
        files: [],
      });
    }
  },
}));
