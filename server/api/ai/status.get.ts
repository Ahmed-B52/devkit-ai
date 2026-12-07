import { defineEventHandler } from "h3";
import { providers } from "../../../shared/ai/complete";
import { getServerCredential } from "../../ai-credential";

export default defineEventHandler(() => ({
  serverKey: Boolean(getServerCredential()),
  providers: providers.map((provider) => ({ id: provider.id, label: provider.label, model: provider.model })),
}));
